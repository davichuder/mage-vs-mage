async page => {
  const check = (value, message) => { if (!value) throw Error(message); };
  const results = [];
  for (const width of [375, 768, 1024, 1440]) {
    const context = await page.context().browser().newContext({ viewport: { width, height: 900 } });
    const p = await context.newPage();
    try {
      await p.clock.install();
      await p.route(/\/src\/game\/engine\.ts(?:\?.*)?$/, async route => {
        const response = await route.fetch();
        const source = (await response.text()).replace('export function createGame(', 'function originalCreateGame(');
        await route.fulfill({ response, body: source + `\nexport function createGame(mode, rng, names) {
          const game = originalCreateGame(mode, rng, names);
          game.active = 0; game.phase = 'move'; game.rolls = []; game.units = [];
          return game;
        }` });
      });
      await p.goto('http://127.0.0.1:5173');
      await p.locator('[data-start="bot"]').click();
      await p.locator('[data-bot-setup] button[type="submit"]').click();
      check(await p.locator('#decision-dialog[open][aria-label="Avance de fase"]').count() === 1, `${width}: missing modal`);
      const during = await p.locator('.tactical-board').boundingBox();
      await p.keyboard.press('Escape');
      check(await p.locator('#decision-dialog[open]').count() === 1, `${width}: dismissed modal`);
      await p.clock.runFor(1400);
      const after = await p.locator('.tactical-board').boundingBox();
      check(during.x === after.x && during.y === after.y, `${width}: board moved`);
      results.push(`${width}: modal board stable`);
    } finally { await context.close(); }
  }
  const context = await page.context().browser().newContext({ reducedMotion: 'reduce' });
  const p = await context.newPage();
  try {
    await p.clock.install();
    await p.route(/\/src\/game\/engine\.ts(?:\?.*)?$/, async route => {
      const response = await route.fetch();
      const source = (await response.text()).replace('export function createGame(', 'function originalCreateGame(');
      await route.fulfill({ response, body: source + `\nexport function createGame(mode, rng, names) {
        let seed = 481516;
        const game = originalCreateGame(mode, () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296), names);
        Math.random = () => 0.5;
        game.active = 0; game.phase = 'combat'; game.rolls = []; game.players[0].turns = 3;
        game.units = [makeUnit({uid:'attacker',id:'M02'},0,6,0), makeUnit({uid:'defender',id:'C01'},1,12,0)];
        return game;
      }` });
    });
    await p.goto('http://127.0.0.1:5173');
    await p.locator('[data-start="bot"]').click();
    await p.locator('[data-bot-setup] button[type="submit"]').click();
    await p.locator('[data-cell="6"]').click();
    await p.locator('[data-cell="12"]').click();
    check(await p.locator('.roll-screen').count() === 1, 'attack roll missing');
    await p.clock.runFor(2000);
    check(await p.locator('[data-roll-next]').count() === 1, 'roll requires confirmation');
    await p.clock.runFor(1000);
    check(await p.locator('[data-roll-next]').count() === 1, 'effect overtook roll');
    await p.locator('[data-roll-next]').click();
    await p.clock.runFor(100);
    check(await p.locator('.effect-notice').innerText().then(text => text.includes('Vértigo')), 'effect feedback missing');
    check(await p.locator('[data-cell="12"] [data-effect-icon="vertigo"][title*="Impide moverse"]').count() === 1, 'status icon missing');
    results.push('forced effect follows confirmed roll with visible feedback');
    await p.locator('[data-rules]').click();
    check(await p.locator('.effect-reference [data-effect-icon]').count() === 6, 'legend missing icons');
    results.push('six effect legend icons');
  } finally { await context.close(); }
  return results;
}
