// Isolated public-zone fixture at createGame; no application-private state access.
async page => {
  const results = [];
  for (const width of [375, 768, 1024, 1440]) {
    const context = await page.context().browser().newContext({ viewport: { width, height: 1000 } });
    const p = await context.newPage();
    try {
      await p.route(/\/src\/game\/engine\.ts(?:\?.*)?$/, async route => {
        const response = await route.fetch();
        const source = (await response.text()).replace('export function createGame(', 'function fixtureOriginalCreateGame(');
        await route.fulfill({ response, body: source + `\nexport function createGame(mode, rng, names) {
          const game = fixtureOriginalCreateGame(mode, rng, names);
          game.active = 0; game.phase = 'deploy'; game.rolls = [];
          for (const player of game.players) { player.grave = player.deck.splice(0, 6); player.exile = player.deck.splice(0, 6); }
          return game;
        }` });
      });
      await p.goto('http://127.0.0.1:5173');
      await p.locator('[data-start="bot"]').click();
      await p.locator('[data-bot-setup] button[type="submit"]').click();
      for (const owner of [0, 1]) for (const [kind, title] of [['grave', 'Cementerio'], ['exile', 'Exilio']]) {
        await p.locator(`[data-zone="${owner}"][data-zone-kind="${kind}"]`).click();
        const data = await p.locator('#reference-dialog').evaluate(dialog => {
          const cards = [...dialog.querySelectorAll('.zone-card')];
          return { title: dialog.querySelector('#reference-title').textContent, owner: document.querySelector('[data-hand-owner]')?.getAttribute('data-hand-owner'),
            cards: cards.map(card => { const r = card.getBoundingClientRect(), badge = card.querySelector('.zone-count .badge').getBoundingClientRect(), sheet = dialog.querySelector('.reference-sheet').getBoundingClientRect(); return { first: card.firstElementChild.classList.contains('zone-count'), value: card.querySelector('.badge').textContent, x: r.right - badge.right, y: badge.top - r.top, overflow: r.right > sheet.right + 0.5 || r.left < sheet.left - 0.5, fullInfo: !!card.querySelector('.inspector-stats, .card-effects') }; }) };
        });
        if (!data.title.startsWith(title) || data.owner !== '0' || data.cards.length < 2 || data.cards.some(c => !c.first || !/^×\d+$/.test(c.value) || c.overflow || c.fullInfo || Math.abs(c.x - data.cards[0].x) > 0.5 || Math.abs(c.y - data.cards[0].y) > 0.5)) throw Error(JSON.stringify({ width, owner, kind, data }));
        await p.locator('#reference-dialog [aria-label="Cerrar"]').click();
      }
      results.push(`${width}: passed`);
    } finally { await context.close(); }
  }
  return results;
}
