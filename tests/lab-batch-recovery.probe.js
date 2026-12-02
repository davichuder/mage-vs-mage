// Run in an isolated Playwright browser context against a local Vite dev server.
async (page, baseUrl = 'http://127.0.0.1:5175') => {
  const context = await page.context().browser().newContext();
  const p = await context.newPage();
  const check = (ok, message) => { if (!ok) throw new Error(message); };
  try {
    await p.goto(new URL('/lab.html', baseUrl).href);
    await p.locator('#setup [type=submit]:enabled').waitFor();
    await p.evaluate(async () => {
      const { withLabDatabase, writeLab } = await import('/src/game/lab-storage.ts');
      const { planBatch } = await import('/src/game/simulation.ts');
      const config = { gamesPerPair: 30, seed: 55, bots: ['easy', 'easy'] };
      await withLabDatabase(db => writeLab(db, { replace: true, batch: { id: 'unknown', revision: 2147483647, config, total: 30, state: 'pending' }, record: { ...planBatch(config)[0], status: 'failed' } }));
    });
    const read = () => p.evaluate(async () => { const { withLabDatabase, readLab } = await import('/src/game/lab-storage.ts'); return withLabDatabase(readLab); });
    const before = JSON.stringify(await read());
    await p.reload();
    await p.locator('#status').filter({ hasText: 'El motor cambió' }).waitFor();
    check(await p.locator('#setup [type=submit]').isDisabled(), 'Incompatible batch allowed start');
    check(!(await p.locator('#resume').isVisible()), 'Incompatible batch offered resume');
    check(await p.locator('#progress').evaluate(el => el.value) === 1, 'Saved result missing');
    for (const type of ['start', 'resume']) {
      const result = await p.evaluate(type => new Promise(resolve => {
        const worker = new Worker('/src/game/simulation.worker.ts', { type: 'module' });
        worker.onmessage = event => { worker.terminate(); resolve(event.data); };
        worker.postMessage(type === 'start' ? { type, expected: 'unknown', config: { gamesPerPair: 30, seed: 55, bots: ['easy', 'easy'] } } : { type, expected: 'unknown' });
      }), type);
      check(result.type === 'error' && result.error.startsWith('El motor cambió'), `Incompatible ${type} was not rejected for its revision`);
      check(JSON.stringify(await read()) === before, `Incompatible ${type} changed the checkpoint`);
    }
    p.once('dialog', dialog => dialog.dismiss());
    await p.locator('#clear-results').click();
    check(JSON.stringify(await read()) === before, 'Dismissed clear changed the checkpoint');
    p.once('dialog', dialog => dialog.accept());
    await p.locator('#clear-results').click();
    await p.locator('#setup [type=submit]:enabled').waitFor();
    check(!(await read()), 'Confirmed clear did not remove the checkpoint');
  } finally { await context.close(); }
}
