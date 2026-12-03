// Run in an isolated Playwright browser context against a local Vite dev server.
async (page, baseUrl = 'http://127.0.0.1:5175') => {
  const context = await page.context().browser().newContext();
  const p = await context.newPage();
  const check = (ok, message) => { if (!ok) throw new Error(message); };
  try {
    await context.addInitScript(() => {
      const NativeWorker = Worker;
      window.probeEvents = [];
      window.Worker = class extends NativeWorker {
        constructor(url, options) {
          if (!String(url).includes('simulation.worker.ts')) { super(url, options); return; }
          const source = `
            const NativeWorker = self.Worker;
            const send = self.postMessage.bind(self);
            self.Worker = class extends NativeWorker {
              postMessage(message) {
                if (message.type === 'match' && message.job.index === 0) { this.held = message; return; }
                if (message.type === 'match' && message.job.index === 1) {
                  this.addEventListener('message', event => {
                    if (event.data.type === 'result') send({ type: '__probe', record: event.data.record });
                  });
                }
                if (message.type === 'cancel' && this.held) { super.postMessage(this.held); this.held = undefined; }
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
    await p.goto(new URL('/lab.html', baseUrl).href);
    await p.locator('#setup [type=submit]:enabled').waitFor();
    await p.locator('[name=mode]').selectOption('pair');
    await p.locator('[name=botA]').selectOption('easy');
    await p.locator('[name=botB]').selectOption('easy');
    await p.locator('[name=size]').selectOption('30');
    await p.locator('[name=seed]').fill('55');
    await p.locator('[name=workers]').selectOption('2');
    await p.locator('#setup [type=submit]').click();
    await p.waitForFunction(() => window.probeEvents.some(event => event.type === '__probe'), null, { timeout: 120000 });
    const read = () => p.evaluate(async () => { const { withLabDatabase, readLab } = await import('/src/game/lab-storage.ts'); return withLabDatabase(readLab); });
    const before = await read();
    const eventsBefore = await p.evaluate(() => window.probeEvents);
    check(eventsBefore.find(event => event.type === '__probe').record.index === 1, 'Did not observe real index 1 result');
    check(before.batch.state === 'pending' && before.records.length === 0 && !eventsBefore.some(event => event.type === 'result'), 'Buffered index 1 escaped before cancellation');
    await p.locator('#cancel').click();
    await p.locator('#status').filter({ hasText: 'Tanda cancelada' }).waitFor({ timeout: 120000 });
    const saved = await read();
    const events = await p.evaluate(() => window.probeEvents);
    const results = events.filter(event => event.type === 'result');
    check(saved.batch.state === 'cancelled' && saved.records.length === 1 && saved.records[0].index === 0 && saved.records[0].status === 'cancelled', `Unexpected checkpoint: ${JSON.stringify(saved)}`);
    check(results.length === 1 && results[0].record.index === 0 && results[0].record.status === 'cancelled' && JSON.stringify(results[0].record) === JSON.stringify(saved.records[0]), `Unexpected public results: ${JSON.stringify(results)}`);
    check(events.filter(event => event.type === 'done').length === 1 && events.find(event => event.type === 'done').state === 'cancelled', 'Missing cancelled done');
    check(await p.locator('#count-processed').textContent() === '1' && await p.locator('#count-cancelled').textContent() === '1', 'UI counts do not match checkpoint');
  } finally { await context.close(); }
}
