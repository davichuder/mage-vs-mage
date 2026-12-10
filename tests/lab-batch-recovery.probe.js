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
    let nativePrompt = false;
    p.on('dialog', dialog => { nativePrompt = true; void dialog.dismiss(); });
    const modal = p.locator('#clear-dialog');
    const open = async () => {
      await p.locator('#clear-results').click();
      check(!nativePrompt, 'Clear opened a native prompt instead of a visible modal');
      await modal.waitFor({ state: 'visible', timeout: 3000 });
    };
    for (const dismissal of ['cancel', 'escape']) {
      await open();
      check(await modal.locator('button:focus').textContent() === 'Cancelar', 'Initial focus is not on the safe action');
      if (dismissal === 'cancel') await modal.getByRole('button', { name: 'Cancelar' }).click();
      else await p.keyboard.press('Escape');
      await modal.waitFor({ state: 'hidden' });
      check(await p.locator('#clear-results').evaluate(el => el === document.activeElement), 'Focus was not restored');
      check(await p.locator('#count-processed').textContent() === '1', `${dismissal} lost the visible result`);
      check(JSON.stringify(await read()) === before, `${dismissal} changed the checkpoint`);
    }
    await p.reload();
    await p.locator('#status').filter({ hasText: 'El motor cambió' }).waitFor();
    check(await p.locator('#count-processed').textContent() === '1', 'Dismissed results did not survive reload');
    await p.setViewportSize({ width: 360, height: 740 });
    await open();
    const box = await modal.locator('.modal-box').boundingBox();
    check(box && box.x >= 0 && box.x + box.width <= 360, 'Modal does not fit a narrow viewport');
    const other = await context.newPage();
    await other.goto(new URL('/lab.html', baseUrl).href);
    await other.evaluate(async () => {
      const { withLabDatabase, readLab, writeLab, labRevision } = await import('/src/game/lab-storage.ts');
      await withLabDatabase(async db => {
        const saved = await readLab(db);
        await writeLab(db, { replace: true, batch: { ...saved.batch, id: 'replacement', revision: labRevision }, record: saved.records[0] });
      });
    });
    await other.close();
    await modal.getByRole('button', { name: 'Limpiar resultados' }).click();
    await p.locator('#status').filter({ hasText: 'La tanda guardada cambió en otra pestaña.' }).waitFor();
    check((await read()).batch.id === 'replacement', 'Stale confirmation removed the replacement batch');
    check(await p.locator('#count-processed').textContent() === '1', 'Stale confirmation lost the visible result');
    await p.locator('#cancel:visible:enabled').click();
    await p.locator('#clear-results:enabled').waitFor();
    check((await read()).batch.state === 'cancelled', 'Parked replacement was not cancelled before clearing');
    check(await p.locator('#count-processed').textContent() === '1', 'Cancellation lost the visible result');
    await open();
    await modal.getByRole('button', { name: 'Limpiar resultados' }).click();
    await p.locator('#count-processed').filter({ hasText: /^0$/ }).waitFor();
    await p.locator('#setup [type=submit]:enabled').waitFor();
    check(await p.locator('#count-processed').textContent() === '0', 'Confirmed clear left visible results');
    await p.reload();
    await p.locator('#setup [type=submit]:enabled').waitFor();
    check(await p.locator('#count-processed').textContent() === '0', 'Confirmed clear did not persist');
    check(!(await read()), 'Confirmed clear did not remove the checkpoint');
  } finally { await context.close(); }
}
