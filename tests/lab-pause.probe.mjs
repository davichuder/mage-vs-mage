// Evaluate this async expression with a Playwright page and the local Vite base URL.
async (page, baseUrl = 'http://127.0.0.1:5175') => {
  const context = await page.context().browser().newContext();
  const p = await context.newPage();
  const check = (ok, message) => { if (!ok) throw new Error(message); };
  let nativeDialog = false;
  p.on('dialog', dialog => { nativeDialog = true; void dialog.dismiss(); });
  try {
    await context.addInitScript(() => {
      const NativeWorker = Worker;
      window.probeEvents = [];
      window.Worker = class extends NativeWorker {
        constructor(url, options) {
          if (!String(url).includes('simulation.worker.ts')) { super(url, options); return; }
          const hold = !sessionStorage.getItem('pause-probe-started');
          sessionStorage.setItem('pause-probe-started', 'yes');
          const source = `
            const NativeWorker = self.Worker;
            const send = self.postMessage.bind(self);
            self.Worker = class extends NativeWorker {
              postMessage(message) {
                if (${hold} && message.type === 'match' && message.job.index === 1) {
                  send({ type: '__probe', kind: 'held', index: 1 });
                  return;
                }
                if (${hold} && message.type === 'match' && message.job.index === 2) {
                  this.addEventListener('message', event => {
                    if (event.data.type === 'result') send({ type: '__probe', kind: 'buffered', index: event.data.record.index });
                  });
                }
                super.postMessage(message);
              }
            };
            const queued = [];
            self.onmessage = event => queued.push(event);
            await import(${JSON.stringify(String(url))});
            const handler = self.onmessage;
            for (const event of queued) handler(event);
          `;
          const blob = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
          super(blob, options);
          URL.revokeObjectURL(blob);
          this.addEventListener('message', event => {
            window.probeEvents.push(event.data);
            if (event.data.type === '__probe') event.stopImmediatePropagation();
          });
        }
      };
    });
    const read = () => p.evaluate(async () => {
      const { withLabDatabase, readLab } = await import('/src/game/lab-storage.ts');
      return withLabDatabase(readLab);
    });
    const counts = () => p.locator('#counts dd').allTextContents();
    await p.goto(new URL('/lab.html', baseUrl).href);
    await p.locator('#setup [type=submit]:enabled').waitFor();
    await p.locator('[name=mode]').selectOption('pair');
    await p.locator('[name=botA]').selectOption('easy');
    await p.locator('[name=botB]').selectOption('easy');
    await p.locator('[name=size]').selectOption('30');
    await p.locator('[name=seed]').fill('55');
    await p.locator('[name=workers]').selectOption('2');
    await p.locator('#setup [type=submit]').click();
    await p.waitForFunction(() => window.probeEvents.some(e => e.kind === 'held') && window.probeEvents.some(e => e.kind === 'buffered') && window.probeEvents.some(e => e.type === 'result' && e.record.index === 0), null, { timeout: 120000 });
    const before = await read();
    // Worker results can precede the throttled dashboard render.
    await p.waitForFunction(() => ['#count-processed', '#count-completed'].every(selector => {
      const count = document.querySelector(selector);
      return count && count.getClientRects().length > 0 && count.textContent === '1';
    }));
    const beforeCounts = await counts();
    const beforeEvents = await p.evaluate(() => window.probeEvents);
    check(before?.batch.state === 'pending' && before.records.length === 1 && before.records[0].index === 0, 'Expected a durable committed prefix and uncommitted in-flight results');
    check(beforeEvents.some(e => e.type === 'ready' && !e.memoryOnly), 'Run was not durable');
    check(beforeEvents.filter(e => e.type === 'result').length === 1, 'Uncommitted result escaped before pause');
    const pause = p.getByRole('button', { name: 'Pausar', exact: true });
    check(await pause.isVisible() && await pause.isEnabled(), 'Pausar missing or disabled while a durable batch runs');
    await pause.click();
    await p.locator('#resume:visible:enabled').waitFor({ timeout: 120000 });
    check(!/cancelada/i.test(await p.locator('#status').innerText()), 'Pause presented as cancellation');
    const paused = await read();
    const pausedEvents = await p.evaluate(() => window.probeEvents);
    check(paused.batch.id === before.batch.id && paused.batch.state === 'pending' && JSON.stringify(paused.records) === JSON.stringify(before.records), 'Pause changed committed identity, state or records');
    check(JSON.stringify(await counts()) === JSON.stringify(beforeCounts), 'Pause changed counts');
    check(pausedEvents.filter(e => e.type === 'result').length === 1 && !paused.records.some(r => r.status === 'cancelled'), 'Pause published an uncommitted or cancelled result');
    check(await p.evaluate(() => navigator.locks.request('mage-vs-mage-lab', { ifAvailable: true }, lock => !!lock)), 'Pause did not release the shared lock');
    await p.reload();
    await p.locator('#resume:visible:enabled').waitFor();
    check(JSON.stringify((await read()).records) === JSON.stringify(before.records), 'Reload lost the committed prefix');
    await p.locator('[name=workers]').selectOption('1');
    await p.locator('#resume').click();
    const dialog = p.locator('#resume-dialog');
    check(await dialog.isVisible(), 'Continue did not open the existing modal');
    check((await read()).batch.id === before.batch.id, 'Opening Continue changed batch identity');
    await dialog.getByRole('button', { name: 'Continuar', exact: true }).click();
    await p.locator('#status').filter({ hasText: 'Tanda finalizada' }).waitFor({ timeout: 120000 });
    const after = await read();
    const resumedEvents = await p.evaluate(() => window.probeEvents);
    check(resumedEvents.find(e => e.type === 'started')?.job.index === 1, 'Continue did not resume the first uncommitted index');
    check(after.batch.id === before.batch.id && after.records.length === 30 && JSON.stringify(after.records.slice(0, 1)) === JSON.stringify(before.records), 'Continue changed identity or committed prefix');
    check(after.records.every((r, i) => r.index === i && r.status !== 'cancelled'), 'Resume left a gap or cancellation marker');
    check(!nativeDialog, 'Native browser dialog appeared');
    return 'PASS durable immediate pause preserves and resumes committed prefix';
  } finally { await context.close(); }
}
