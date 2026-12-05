// Run against an existing local Vite server with isolated Playwright contexts.
async (page, base = 'http://127.0.0.1:5175') => {
  const assert = (await import('node:assert/strict')).default;
  const browser = page.context().browser();
  for (const over of [false, true]) {
    const context = await browser.newContext({ reducedMotion: 'reduce' });
    const page = await context.newPage();
    try {
      await page.clock.install();
      await page.clock.pauseAt(Date.now());
      await page.route(/\/src\/game\/engine\.ts(?:\?.*)?$/, async route => {
        const response = await route.fetch();
        const source = (await response.text()).replace('export function createLiveGame(', 'function originalCreateLiveGame(');
        await route.fulfill({ response, body: source + `\nexport function createLiveGame(...args) {
          const game = originalCreateLiveGame(...args);
          game.active = 0; game.phase = 'combat'; game.units = []; game.rolls = [];
          const player = game.players[0];
          while (player.hand.length < ${over ? 8 : 6}) player.hand.push(player.deck.shift());
          return game;
        }` });
      });
      await page.goto(`${base}/`);
      await page.locator('[data-start="bot"]').click();
      await page.locator('[data-bot-setup] button[type="submit"]').click();
      assert.equal(await page.locator('.phase-track li').count(), 7);
      await page.clock.runFor(1400);
      if (over) {
        assert.equal(await page.locator('[data-action]').filter({ hasText: 'Finalizar turno' }).count(), 0);
        await page.locator('[data-select-card]').first().click();
        await page.getByText('Descartar esta carta', { exact: true }).click();
      }
      await page.clock.runFor(2000);
      assert.match(await page.locator('.current-phase').innerText(), /7\. Fin de turno/);
      assert.equal(await page.locator('[data-action]').filter({ hasText: 'Finalizar turno' }).count(), 1);
      await page.keyboard.press('Escape');
      await page.clock.runFor(10000);
      assert.match(await page.locator('.current-phase').innerText(), /7\. Fin de turno/);
      await page.locator('[data-action]').filter({ hasText: 'Finalizar turno' }).click();
      assert.match(await page.locator('.turn-panel').innerText(), /Turno 2/);
      console.log(`PASS human ${over ? 'selected discard' : 'within limit'}`);
    } finally { await context.close(); }
  }
  for (const spectator of [false, true]) {
    const context = await browser.newContext({ reducedMotion: 'reduce' });
    const page = await context.newPage();
    try {
      await page.clock.install();
      await page.clock.pauseAt(Date.now());
      await page.route(/\/src\/game\/engine\.ts(?:\?.*)?$/, async route => {
        const response = await route.fetch();
        const source = (await response.text()).replace('export function createLiveGame(', 'function originalCreateLiveGame(');
        await route.fulfill({ response, body: source + `\nexport function createLiveGame(...args) {
          const game = originalCreateLiveGame(...args);
          game.active = ${spectator ? 0 : 1}; game.phase = 'discard'; game.units = []; game.rolls = [];
          return game;
        }` });
      });
      await page.goto(`${base}/`);
      if (spectator) {
        await page.getByRole('button', { name: 'Observar bots', exact: true }).click();
        await page.getByRole('button', { name: 'Observar duelo', exact: true }).click();
        await page.locator('[data-spectator-pause]').click();
        await page.locator('[data-spectator-step]').click();
        await page.clock.runFor(500);
        assert.match(await page.locator('.current-phase').innerText(), /7\. Fin de turno/);
        await page.clock.runFor(500);
        assert.match(await page.locator('.turn-panel').innerText(), /Turno 2/);
        await page.clock.runFor(5000);
        assert.match(await page.locator('.turn-panel').innerText(), /Turno 2/);
      } else {
        await page.locator('[data-start="bot"]').click();
        await page.locator('[data-bot-setup] button[type="submit"]').click();
        await page.clock.runFor(1400);
        assert.match(await page.locator('.current-phase').innerText(), /7\. Fin de turno/);
        assert.match(await page.locator('.turn-panel').innerText(), /Turno 1/);
        await page.clock.runFor(1000);
        assert.match(await page.locator('.turn-panel').innerText(), /Turno 2/);
      }
      console.log(`PASS ${spectator ? 'spectator step across cleanup' : 'bot waits and advances'}`);
    } finally { await context.close(); }
  }
  return 'end-turn phase presentation passed';
}
