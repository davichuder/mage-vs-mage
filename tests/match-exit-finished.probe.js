// Run against local Vite in an isolated Playwright context.
async (page, base = 'http://127.0.0.1:5175') => {
  const context = await page.context().browser().newContext({ reducedMotion: 'reduce' });
  try {
    await context.route('**/*', route =>
      route.request().url().startsWith(`${base}/`) ? route.continue() : route.abort());
    const p = await context.newPage();
    await p.addInitScript(() => {
      let seed = 412;
      Math.random = () => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296);
    });
    await p.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
    await p.clock.pauseAt(new Date('2026-01-01T00:00:01Z'));
    await p.goto(`${base}/`);

    const native = [];
    p.on('dialog', async dialog => { native.push(dialog.message()); await dialog.accept(); });
    const click = selector => p.locator(selector).click();
    await click('[data-start=spectator]');
    for (const i of [0, 1]) await p.locator(`[name=bot-${i}]`).selectOption('hard');
    await click('[data-spectator-setup] [type=submit]');
    await click('[data-spectator-pause]');
    await click('[data-spectator-step]');
    await p.clock.runFor(1500);
    await click('[data-restart]');
    await p.getByRole('dialog', { name: '¿Reiniciar la partida?' }).getByRole('button', { name: 'Reiniciar partida' }).click();
    await p.locator('[data-spectator-speed]').selectOption('50');

    const victory = p.locator('.victory-panel');
    for (let i = 0; i < 10 && !await victory.count(); i++) await p.clock.runFor(5000);
    await victory.waitFor({ timeout: 2500 });

    const promptsBeforeExit = native.length;
    await victory.getByRole('button', { name: 'Salir', exact: true }).click({ timeout: 2500 });
    await p.locator('[data-start=spectator]').waitFor({ timeout: 2500 });
    if (native.length !== promptsBeforeExit || await p.locator('#exit-title').count()) {
      throw Error('Finished exit must not ask for confirmation');
    }
  } finally {
    await context.close();
  }
}
