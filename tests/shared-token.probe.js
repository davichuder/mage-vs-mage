// Isolated createGame fixture; rendered board uses the normal application interface.
async page => {
  const context = await page.context().browser().newContext();
  const p = await context.newPage();
  try {
    await p.route(/\/src\/game\/engine\.ts(?:\?.*)?$/, async route => {
      const response = await route.fetch();
      const source = (await response.text()).replace('export function createGame(', 'function originalCreateGame(');
      await route.fulfill({ response, body: source + `\nexport function createGame(mode, rng, names) {
        const game = originalCreateGame(mode, rng, names);
        game.active = 0; game.phase = 'combat'; game.rolls = []; game.players[0].turns = 3;
        game.units = [0, 1].flatMap(owner => ['C01', 'C02', 'M02', 'H01'].map((id, i) => {
          const unit = makeUnit({ uid: owner + '-' + id, id }, owner, owner * 12 + i, 0);
          Object.assign(unit, { damage: 1, resPenalty: 1, stunUntil: 4, bleedOn: 4, equipment: { uid: owner + '-eq-' + i, id: 'H02' } });
          return unit;
        }));
        return game;
      }` });
    });
    await p.goto('http://127.0.0.1:5173');
    await p.locator('[data-start="bot"]').click();
    await p.locator('[data-bot-setup] button[type="submit"]').click();
    for (const owner of [0, 1]) for (const [i, id] of ['C01', 'C02', 'M02', 'H01'].entries()) {
      const cell = owner * 12 + i;
      const button = p.locator(`[data-cell="${cell}"]`);
      const expected = id === 'C01' ? ['1', '3'] : ['2', '1'];
      const values = await button.locator('.unit-values b').allInnerTexts();
      if (await button.locator(`.unit-token.owner-${owner} [data-piece="${id}"]`).count() !== 1 ||
          await button.locator('.unit-status [data-effect-icon="vertigo"][title*="Impide moverse"]').count() !== 1 ||
          await button.locator('.unit-status [data-effect-icon="bleed"][title*="movimiento voluntario"]').count() !== 1 ||
          await button.locator('.unit-status [data-effect-icon="rend"][title*="Reduce su RES"]').count() !== 1 ||
          await button.locator('.unit-status').innerText() !== '−1' ||
          await button.locator('.equipped-mark[title="Equipamiento Fantasmal"]').count() !== 1 ||
          values.join(',') !== expected.join(',') ||
          !(await button.getAttribute('aria-label')).includes(`RES restante ${expected[1]}`) ||
          await button.getAttribute('data-focus-key') !== `cell-${cell}`) {
        throw Error(`Incorrect shared token: owner ${owner}, ${id}, cell ${cell}`);
      }
    }
    return '8 damaged, equipped and status-marked tokens passed for both owners';
  } finally { await context.close(); }
}
