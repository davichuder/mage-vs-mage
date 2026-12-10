// Run in an isolated Playwright browser context against a local Vite dev server.
async (page, baseUrl = 'http://127.0.0.1:5175') => {
  const context = await page.context().browser().newContext();
  const p = await context.newPage();
  const check = (ok, message) => { if (!ok) throw new Error(message); };
  try {
    await context.addInitScript(() => {
      const NativeWorker = Worker;
      let runs = 0;
      window.probeEvents = [];
      window.Worker = class extends NativeWorker {
        constructor(url, options) {
          if (!String(url).includes('simulation.worker.ts')) { super(url, options); return; }
          const fault = runs++ === 0;
          const source = `
            const trace = detail => self.postMessage({ type: '__probe', ...detail });
            const nativeTransaction = IDBDatabase.prototype.transaction;
            const nativeAdd = IDBObjectStore.prototype.add;
            const nativePut = IDBObjectStore.prototype.put;
            const changes = new WeakMap();
            IDBDatabase.prototype.transaction = function(...args) {
              const tx = nativeTransaction.apply(this, args);
              if (this.name === 'mage-vs-mage-lab' && args[1] === 'readwrite') {
                const entry = {}; changes.set(tx, entry);
                tx.addEventListener('complete', () => trace({ kind: 'commit', ...entry }));
                tx.addEventListener('abort', () => trace({ kind: 'abort', ...entry }));
              }
              return tx;
            };
            IDBObjectStore.prototype.put = function(value, key) {
              const entry = changes.get(this.transaction);
              if (entry && key === 'batch') entry.state = value.state;
              return nativePut.apply(this, arguments);
            };
            IDBObjectStore.prototype.add = function(value, key) {
              const request = nativeAdd.apply(this, arguments);
              const entry = changes.get(this.transaction);
              if (entry) {
                entry.index = value.index;
                request.addEventListener('success', () => {
                  trace({ kind: 'add', index: value.index });
                  if (${fault} && value.index === 29) this.transaction.abort();
                });
              }
              return request;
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
            window.probeEvents.push({ run: runs, ...event.data });
            if (event.data.type === '__probe') event.stopImmediatePropagation();
          });
        }
      };
    });
    await p.goto(new URL('/lab.html', baseUrl).href);
    await p.locator('#setup [type=submit]:enabled').waitFor();
    await p.evaluate(async () => {
      const { withLabDatabase, writeLab, labRevision } = await import('/src/game/lab-storage.ts');
      const { planBatch } = await import('/src/game/simulation.ts');
      const config = { gamesPerPair: 30, seed: 55, bots: ['easy', 'easy'] };
      const batch = { id: 'checkpoint-probe', revision: labRevision, config, total: 30, state: 'pending' };
      const jobs = planBatch(config, true);
      await withLabDatabase(async db => {
        await writeLab(db, { replace: true, batch });
        for (const job of jobs.slice(0, 28)) await writeLab(db, { record: { ...job, status: 'failed' } });
      });
    });
    const read = () => p.evaluate(async () => { const { withLabDatabase, readLab } = await import('/src/game/lab-storage.ts'); return withLabDatabase(readLab); });
    await p.reload();
    await p.locator('#resume:visible').waitFor();
    await p.locator('[name=workers]').selectOption('1');
    await p.locator('#resume').click();
    await p.locator('#resume-dialog').getByRole('button', { name: 'Continuar' }).click();
    await p.locator('#status').filter({ hasText: 'No se pudo guardar el avance' }).waitFor({ timeout: 120000 });
    await p.locator('#resume:visible:enabled').waitFor();
    const saved = await read();
    const first = await p.evaluate(() => window.probeEvents);
    const position = (events, predicate) => events.findIndex(predicate);
    const commit28 = position(first, e => e.kind === 'commit' && e.index === 28 && e.state === 'pending');
    const result28 = position(first, e => e.type === 'result' && e.record.index === 28);
    const add29 = position(first, e => e.kind === 'add' && e.index === 29);
    const abort29 = position(first, e => e.kind === 'abort' && e.index === 29 && e.state === 'finished');
    const error = position(first, e => e.type === 'error');
    check(commit28 >= 0 && commit28 < result28 && result28 < add29 && add29 < abort29 && abort29 < error, `Fault ordering: ${JSON.stringify(first)}`);
    check(first.filter(e => e.type === 'result').length === 1 && !first.some(e => e.type === 'done'), 'Fault published a terminal result or done');
    check(saved.batch.state === 'pending' && saved.records.length === 29 && saved.records.every((r, i) => r.index === i) && JSON.stringify(saved.records[28]) === JSON.stringify(first[result28].record), 'Abort changed the pending checkpoint');
    check(await p.locator('#count-processed').textContent() === '29', 'UI did not restore the committed prefix');
    await p.locator('#resume').click();
    await p.locator('#resume-dialog').getByRole('button', { name: 'Continuar' }).click();
    await p.locator('#status').filter({ hasText: 'Tanda finalizada' }).waitFor({ timeout: 120000 });
    const final = await read();
    const all = await p.evaluate(() => window.probeEvents);
    const second = all.slice(first.length);
    const commit29 = position(second, e => e.kind === 'commit' && e.index === 29 && e.state === 'finished');
    const result29 = position(second, e => e.type === 'result' && e.record.index === 29);
    const done = position(second, e => e.type === 'done' && e.state === 'finished');
    check(commit29 >= 0 && commit29 < result29 && result29 < done && second.filter(e => e.type === 'result').length === 1 && second.filter(e => e.type === 'done').length === 1 && !second.some(e => e.type === 'error'), `Resume ordering: ${JSON.stringify(second)}`);
    check(final.batch.state === 'finished' && final.records.length === 30 && final.records.every((r, i) => r.index === i) && JSON.stringify(final.records.slice(0, 29)) === JSON.stringify(saved.records) && JSON.stringify(final.records[29]) === JSON.stringify(second[result29].record), 'Finished checkpoint is incorrect');
    check(await p.locator('#count-processed').textContent() === '30', 'UI did not show the finished batch');
  } finally { await context.close(); }
}
