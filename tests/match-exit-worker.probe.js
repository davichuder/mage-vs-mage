// Run against local Vite in an isolated Playwright context.
async (page, base = 'http://127.0.0.1:5175') => {
  const context = await page.context().browser().newContext();
  const p = await context.newPage();
  try {
    await p.addInitScript(() => {
      window.heldWorkers = [];
      window.Worker = class {
        postMessage() { window.heldWorkers.push(this); }
        terminate() { this.stopped = true; }
      };
    });
    const check = (value, message) => { if (!value) throw Error(message); };
    const workers = () => p.evaluate(() => window.heldWorkers.map(worker => !!worker.stopped));
    const state = () => p.locator('main.match').evaluate(el => el.innerHTML);
    const held = n => p.waitForFunction(n => window.heldWorkers.length === n, n, { timeout: 5000 });
    const replay = index => p.evaluate(index => window.heldWorkers[index].onmessage({ data: {} }), index);
    await p.goto(`${base}/`);
    await p.locator('[data-start=spectator]').click();
    for (const n of [0, 1]) await p.locator(`[name=bot-${n}]`).selectOption('very-hard');
    await p.locator('[data-spectator-setup] button[type=submit]').click();
    await held(1);
    const exit = p.locator('[data-exit]');
    const dialog = p.getByRole('dialog', { name: '¿Abandonar la partida?' });
    const first = await state();
    await exit.click();
    check((await workers())[0], 'Opening confirmation must terminate in-flight work');
    await replay(0);
    check(await state() === first, 'Old response advanced the match under the dialog');
    await dialog.getByRole('button', { name: 'Seguir jugando' }).click();
    await held(2);
    await replay(0);
    check(await state() === first, 'Old response advanced the match after cancel');
    await replay(1);
    check(await state() !== first, 'Replacement response did not advance the match');
    await held(3);
    await exit.click();
    await dialog.getByRole('button', { name: 'Abandonar partida' }).click();
    await p.locator('[data-start=spectator]').waitFor();
    await replay(2);
    const terminated = await workers();
    check(terminated.length === 3 && terminated.every(Boolean), 'Worker escaped termination');
    check(await p.locator('main.match').count() === 0, 'Old response restored an abandoned duel');
    return { workerPosts: terminated.length, terminated };
  } finally { await context.close(); }
}
