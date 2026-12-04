// Exercise presentation through the public createLiveGame boundary.
async (page, base = 'http://127.0.0.1:5175') => {
  const check = (condition, message) => { if (!condition) throw Error(message); };
  for (const width of [375, 768, 1024, 1440]) {
    for (const reducedMotion of ['reduce', 'no-preference']) {
      for (const mode of ['hotseat', 'bot']) {
        for (const botTurn of mode === 'bot' ? [false, true] : [false]) {
          const context = await page.context().browser().newContext({ viewport: { width, height: 900 }, reducedMotion });
          const p = await context.newPage();
          try {
            await p.clock.install();
            await p.clock.pauseAt(Date.now());
            await p.route(/\/src\/game\/engine\.ts(?:\?.*)?$/, async route => {
              const response = await route.fetch();
              const source = (await response.text()).replace('export function createLiveGame(', 'function originalCreateLiveGame(');
              await route.fulfill({ response, body: source + `
export function createLiveGame(mode, rng, names) {
  let seed = 321;
  const game = originalCreateLiveGame(mode, () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296), names);
  game.active = ${botTurn ? 1 : 0}; game.phase = 'combat'; game.units = []; game.rolls = [];
  const player = game.players[game.active];
  while (player.hand.length < 8) player.hand.push(player.deck.shift());
  return game;
}` });
            });
            await p.goto(`${base}/`);
            if (mode === 'hotseat') {
              await p.locator('[data-start="hotseat"]').click();
              await p.locator('#south-name').fill('South');
              await p.locator('#north-name').fill('North');
              await p.locator('[data-local-setup] button[type="submit"]').click();
              await p.locator('[data-ready]').click();
            } else { await p.locator('[data-start="bot"]').click(); await p.locator('[data-bot-setup] button[type="submit"]').click(); }
            check(await p.locator('.phase-track li').count() === 7, 'seven phases required');
            check(await p.locator('#decision-dialog').count() === 1, 'empty combat notice missing');
            await p.clock.runFor(1400);
            check(await p.locator('#decision-dialog').count() === 0, 'mandatory discard must precede cleanup notice');
            check(await p.locator('[data-action]').filter({ hasText: 'Finalizar turno' }).count() === 0, 'cannot finish before discard');
            if (botTurn) {
              await p.clock.runFor(reducedMotion === 'reduce' ? 100 : 500);
            } else {
              await p.locator('[data-select-card]').first().click();
              await p.getByText('Descartar esta carta', { exact: true }).click();
            }
            check((await p.locator('#decision-dialog').innerText()).includes('Limpieza completa'), 'cleanup notice missing');
            check(await p.locator('[data-action]').filter({ hasText: 'Finalizar turno' }).count() === 0, 'finalize exposed behind notice');
            await p.clock.runFor(1400);
            if (botTurn) {
              check(await p.locator('[data-action]').filter({ hasText: 'Finalizar turno' }).count() === 0, 'bot must not expose human finalize');
              await p.clock.runFor(reducedMotion === 'reduce' ? 100 : 500);
              check((await p.locator('.turn-panel').innerText()).includes('Turno 2'), 'bot did not end turn');
            } else {
              await p.locator('[data-action]').filter({ hasText: 'Finalizar turno' }).click();
              if (mode === 'hotseat') check(await p.locator('[data-ready]').count() === 1, 'handoff missing');
              else check((await p.locator('.turn-panel').innerText()).includes('Turno 2'), 'human did not end turn');
            }
          } catch (error) {
            throw Error(`${width}/${reducedMotion}/${mode}/bot=${botTurn}: ${error.message}`);
          } finally { await context.close(); }
        }
      }
    }
  }
  return 'turn cycle presentation passed';
}
