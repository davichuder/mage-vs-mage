// Exercise public reset/exit handlers synthetically while a modal blocks real clicks.
async page => {
  const check = (ok, message) => { if (!ok) throw Error(message); };
  const results = [];
  for (const reducedMotion of ['no-preference', 'reduce']) {
    for (const phase of ['combat', 'discard']) {
      for (const control of ['restart', 'exit']) {
        const context = await page.context().browser().newContext({ reducedMotion });
        const p = await context.newPage();
        try {
          await p.clock.install();
          await p.clock.pauseAt(Date.now());
          await p.addInitScript(() => { window.confirm = () => true; });
          await p.route(/\/src\/game\/engine\.ts(?:\?.*)?$/, async route => {
            const response = await route.fetch();
            const source = (await response.text()).replace('export function createGame(', 'function originalCreateGame(');
            await route.fulfill({ response, body: source + `
let fixtureStarts = 0;
export function createGame(mode, rng, names) {
  let seed = 41827;
  const game = originalCreateGame(mode, () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296), names);
  game.active = 0;
  game.phase = fixtureStarts++ === 0 ? '${phase}' : 'recharge';
  game.rolls = [];
  game.units = [];
  return game;
}` });
          });
          await p.goto('http://127.0.0.1:5173');
          await p.locator('[data-start="bot"]').click();
          await p.locator('[data-bot-setup] button[type="submit"]').click();
          check(await p.locator('#decision-dialog[open]').count() === 1, `${phase}: missing notice`);
          await p.clock.runFor(1300);
          // Native modality makes these controls inert to real users; this tests cancellation guards.
          await p.evaluate(name => document.querySelector(`.topbar [data-${name}]`).click(), control);
          await p.clock.runFor(10000);
          if (control === 'exit') {
            check(await p.locator('[data-start="bot"]').count() === 1, 'Exit did not retain setup');
            check(await p.locator('#decision-dialog').count() === 0, 'Stale notice survived exit');
          } else {
            check((await p.locator('.current-phase').innerText()).trim() === '1. Recarga', 'Old notice acted on restarted game');
            check(await p.locator('#decision-dialog').count() === 0, 'Stale notice survived restart');
            check(await p.getByText('Finalizar turno', { exact: true }).count() === 0, 'Old cleanup enabled a new-game finalizer');
          }
          results.push(`${reducedMotion}/${phase}/${control}: old notice cannot advance or finalize`);
        } finally {
          await context.close();
        }
      }
    }
  }
  return results;
}
