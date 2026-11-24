// Isolated public createGame fixtures; no private UI state access.
async page => {
  const check = (ok, message) => {
    if (!ok) throw Error(message);
  };

  for (const scenario of ['empty', 'sole', 'multiple', 'statuses']) {
    const context = await page.context().browser().newContext({
      viewport: { width: 1440, height: 1000 },
      reducedMotion: 'reduce',
    });
    const p = await context.newPage();

    try {
      await p.clock.install();
      await p.clock.pauseAt(Date.now());
      await p.route(/\/src\/game\/engine\.ts(?:\?.*)?$/, async route => {
        const response = await route.fetch();
        const source = (await response.text()).replace(
          'export function createGame(',
          'function originalCreateGame(',
        );
        await route.fulfill({
          response,
          body: source + `
export function createGame(mode, rng, names) {
  let seed = 481516;
  const game = originalCreateGame(mode, () =>
    ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0)
      / 4294967296), names);
  game.active = 0;
  game.phase = '${scenario === 'empty' ? 'move' : 'combat'}';
  game.rolls = [];
  game.units = [];
  game.players[0].turns = 3;
  if ('${scenario}' === 'sole') game.players[1].hand = [];
  if (['sole', 'multiple'].includes('${scenario}'))
    game.pending = {
      kind: 'effect', owner: 0,
      target: 'mage-1', attackType: 'mental'
    };
  if ('${scenario}' === 'statuses') {
    game.units = [makeUnit({uid:'a', id:'M02'}, 0, 6, 0), makeUnit({uid:'ready', id:'M01'}, 0, 7, 0)];
    Object.assign(game.units[0], {
      damage: 1, resPenalty: 1, stunUntil: 4, bleedOn: 4
    });
    game.players[1].delirium = 2;
  }
  return game;
}`,
        });
      });

      await p.goto('http://127.0.0.1:5173');
      await p.locator('[data-start="bot"]').click();
      await p.locator('[data-bot-setup] button[type="submit"]').click();

      if (scenario === 'empty') {
        const board = p.locator('.tactical-board');
        const before = await board.boundingBox();
        check(await p.evaluate(() => {
          const d = document.querySelector('#decision-dialog');
          const r = document.querySelector('.tactical-board')
            .getBoundingClientRect();
          return d.matches(':modal') &&
            d.contains(document.activeElement) &&
            document.elementFromPoint(
              r.x + r.width / 2, r.y + r.height / 2
            ).closest('#decision-dialog') === d;
        }), 'Phase modal must focus and block the board');
        await p.keyboard.press('Escape');
        await p.clock.runFor(1399);
        check(await p.locator('#decision-dialog[open]').count() === 1,
          'Phase must not advance before 1400ms');
        await p.clock.runFor(1);
        check(await p.locator('#decision-dialog').count() === 1,
          'Empty combat must show its own notice');
        await p.clock.runFor(1400);
        check((await p.locator('#decision-dialog').innerText()).includes('Limpieza completa'),
          'Cleanup must show its completion notice');
        await p.clock.runFor(1400);
        check(await p.locator('[data-action]').filter({ hasText: 'Finalizar turno' }).count() === 1,
          'Finalize appears after cleanup notice');
        check(JSON.stringify(before) ===
          JSON.stringify(await board.boundingBox()), 'Board shifted');
      } else if (scenario === 'sole') {
        check(await p.locator('#decision-dialog').count() === 0,
          'Sole effect must not require selection');
        await p.clock.runFor(99);
        check(await p.locator('.effect-notice').count() === 0,
          'Effect timer fired early');
        await p.clock.runFor(1);
        check((await p.locator('.effect-notice').innerText())
          .startsWith('Efecto aplicado: Delirio.'), 'Missing feedback');
        check(await p.locator('[data-effect-icon="delirium"]')
          .innerText() === '2', 'Wrong Delirio duration');
      } else if (scenario === 'multiple') {
        await p.clock.runFor(1000);
        check(await p.locator('#decision-dialog [data-action]')
          .count() === 2, 'Multiple effects must retain selection');
        check(await p.locator('.effect-notice').count() === 0,
          'Multiple effects must not auto-apply');
      } else {
        for (const icon of await p.locator('[data-effect-icon]').all()) {
          await icon.scrollIntoViewIfNeeded();
          check(await icon.evaluate(el => {
            const r = el.getBoundingClientRect();
            const hit = document.elementFromPoint(
              r.x + r.width / 2, r.y + r.height / 2
            );
            return el.title.includes(': ') && el.contains(hit);
          }), 'Applied-effect description is not hover-reachable');
        }
      }
    } finally {
      await context.close();
    }
  }
  return 'S1/S5/S6 independent boundary checks passed';
}
