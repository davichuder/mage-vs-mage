// Exercise public reset/exit handlers synthetically while a modal blocks real clicks.
async (page, base = 'http://127.0.0.1:5175') => {
  const check = (ok, message) => { if (!ok) throw Error(message); };
  const results = [];
  for (const reducedMotion of ['no-preference', 'reduce']) {
    for (const phase of ['combat', 'discard']) {
      for (const control of ['restart', 'exit']) {
        const context = await page.context().browser().newContext({ reducedMotion });
        const p = await context.newPage();
        try {
          const time = new Date('2026-01-01T00:00:00Z');
          await p.clock.install({ time });
          await p.clock.pauseAt(new Date(+time + 1000));
          await p.route(/\/src\/game\/engine\.ts(?:\?.*)?$/, async route => {
            const response = await route.fetch();
            const source = (await response.text()).replace('export function createLiveGame(', 'function originalCreateLiveGame(');
            await route.fulfill({ response, body: source + `
let fixtureStarts = 0;
export function createLiveGame(mode, rng, names) {
  let seed = 41827;
  const game = originalCreateLiveGame(mode, () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296), names);
  game.active = 0;
  game.phase = fixtureStarts++ === 0 ? '${phase}' : 'recharge';
  game.rolls = [];
  game.units = [];
  return game;
}` });
          });
          await p.goto(`${base}/`);
          await p.locator('[data-start="bot"]').click();
          await p.locator('[data-bot-setup] button[type="submit"]').click();
          check(await p.locator('#decision-dialog[open]').count() === 1, `${phase}: missing notice`);
          await p.clock.runFor(1300);
          // Native modality makes these controls inert to real users; this tests cancellation guards.
          await p.evaluate(name => document.querySelector(`.topbar [data-${name}]`).click(), control);
          const confirmation = p.getByRole('dialog', { name: control === 'restart' ? '¿Reiniciar la partida?' : '¿Abandonar la partida?' });
          await confirmation.getByRole('button', { name: control === 'restart' ? 'Reiniciar partida' : 'Abandonar partida' }).click();
          await p.locator(control === 'restart' ? '#restart-title' : '#exit-title').waitFor({ state: 'detached' });
          if (control === 'restart') {
            const phaseAfterRestart = (await p.locator('.current-phase').innerText()).trim();
            check(phaseAfterRestart === '1. Recarga', `${reducedMotion}/${phase}/${control}: restart started in ${JSON.stringify(phaseAfterRestart)}`);
          }
          await p.clock.runFor(10000);
          if (control === 'exit') {
            check(await p.locator('[data-start="bot"]').count() === 1, 'Exit did not retain setup');
            check(await p.locator('#decision-dialog').count() === 0, 'Stale notice survived exit');
          } else {
            const currentPhase = (await p.locator('.current-phase').innerText()).trim();
            check(currentPhase === '1. Recarga', `${reducedMotion}/${phase}/${control}: old notice acted on restarted game: ${JSON.stringify(currentPhase)}`);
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
