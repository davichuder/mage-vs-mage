// Isolated createGame fixture; all interactions and legality use the real engine.
async (page) => {
  const browser = page.context().browser();
  const results = [];
  for (const width of [375, 768, 1024, 1440]) {
    const context = await browser.newContext({ viewport: { width, height: 1000 } });
    const p = await context.newPage();
    try {
      await p.route(/\/src\/game\/engine\.ts(?:\?.*)?$/, async route => {
        const response = await route.fetch();
        const source = (await response.text()).replace('export function createGame(', 'function fixtureOriginalCreateGame(');
        await route.fulfill({ response, body: source + `\nexport function createGame(mode, rng, names) {
          const game = fixtureOriginalCreateGame(mode, rng, names);
          game.active = 0; game.phase = 'combat'; game.rolls = []; game.players[0].turns = 3;
          game.units = [makeUnit({uid:'fixture-body',id:'C03'},0,18,0), makeUnit({uid:'fixture-mind',id:'M01'},0,1,0)];
          game.units[1].equipment = {uid:'fixture-equipment',id:'H02'};
          return game;
        }` });
      });
      await p.goto('http://127.0.0.1:5173');
      await p.locator('[data-start="bot"]').click();
      await p.locator('[data-bot-setup] button[type="submit"]').click();
      const measure = () => p.evaluate(() => Object.fromEntries(['.tactical-board', '[data-cell="18"]', '.turn-panel', '.player-bar'].map(s => {
        const r = document.querySelector(s).getBoundingClientRect();
        return [s, [r.x + scrollX, r.y + scrollY, r.width, r.height]];
      })));
      const before = await measure();
      await p.locator('[data-cell="18"]').click();
      const body = await measure();
      if (!await p.locator('[data-mage-target] [data-action]').count()) throw Error('physical mage target missing');
      if ((await p.locator('[data-mage-target] [data-action]').innerText()).match(/Vida|Cordura/)) throw Error('single mage attack repeats its damage kind');
      await p.locator('[data-cell="1"]').click();
      const equipped = await measure();
      if (await p.locator('#decision-dialog').count()) throw Error('attack type requested before choosing a target');
      const mageChoices = p.locator('[data-mage-target] [data-action]');
      if (await mageChoices.count() !== 2) throw Error('equipped mage attack must retain both damage kinds');
      const labels = await mageChoices.allTextContents();
      if (!labels.some(label => label.includes('Vida')) || !labels.some(label => label.includes('Cordura'))) throw Error('multiple damage kinds are not distinguished');
      await mageChoices.filter({ hasText: 'Cordura' }).focus();
      await p.keyboard.press('Enter');
      if (!await p.locator('#decision-dialog .roll-screen').count()) throw Error('keyboard mage attack did not roll');
      const target = await measure();
      for (const [step, current] of Object.entries({ body, equipped, target })) {
        for (const key of ['.tactical-board', '[data-cell="18"]']) if (before[key].some((n, i) => Math.abs(n - current[key][i]) > 0.5)) {
          throw Error(`${width} ${step} ${key}: ${JSON.stringify({ before, after: current })}`);
        }
      }
      results.push({ width, before, body, equipped, target });
    } finally { await context.close(); }
  }
  return results;
}
