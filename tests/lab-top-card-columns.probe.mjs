// Run against a local Vite server in an isolated Playwright browser context.
async (hostPage, baseUrl) => {
  const context = await hostPage.context().browser().newContext({ viewport: { width: 1920, height: 900 } });
  const page = await context.newPage();
  const assert = {
    equal: (a, b, message) => { if (a !== b) throw Error(`${message}: ${a} !== ${b}`); },
    notEqual: (a, b, message) => { if (a === b) throw Error(message); },
    deepEqual: (a, b, message) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw Error(`${message}: ${JSON.stringify(a)} !== ${JSON.stringify(b)}`); },
    ok: (value, message) => { if (!value) throw Error(message); },
  };
  try {
  await page.goto(new URL('/lab.html', baseUrl).href);
  await page.locator('#setup [type=submit]:enabled').waitFor();
  const expected = await page.evaluate(async () => {
    const { withLabDatabase, writeLab, labRevision } = await import('/src/game/lab-storage.ts');
    const { planBatch, seededRng } = await import('/src/game/simulation.ts');
    const { createGame } = await import('/src/game/engine.ts');
    const { createMatchStats, matchSnapshot } = await import('/src/game/statistics.ts');
    const { PLAYABLE_CARD_BY_ID: cards } = await import('/src/game/cards.ts');
    const config = { gamesPerPair: 30, seed: 42, bots: ['easy', 'medium'] };
    const jobs = planBatch(config);
    const creatures = Object.values(cards).filter(card => card.kind === 'creature').slice(0, 11);
    const plays = [
      { ...Object.fromEntries(creatures.map((card, i) => [card.id, 20 - i])), C04: 4, M03: 3, H02: 2 },
      { C01: 2, C02: 1, C04: 5, H02: 3 },
    ];
    const game = createGame('bot', seededRng(jobs[0].seed), jobs[0].bots);
    game.winner = 0; game.phase = 'finished';
    const stats = createMatchStats(game);
    stats.cardActions[0].plays = plays[0]; stats.cardActions[1].plays = plays[1];
    await withLabDatabase(async db => {
      await writeLab(db, { replace: true, batch: { id: 'columns-probe', revision: labRevision, config, total: jobs.length, state: 'cancelled' } });
      await writeLab(db, { record: { ...jobs[0], status: 'completed', snapshot: matchSnapshot(game, stats) } });
      await writeLab(db, { record: { ...jobs[1], status: 'failed', snapshot: matchSnapshot(game, stats) } });
    });
    const ranking = (owners, limit) => ['creature', 'spell', 'equipment'].map(kind => {
      const counts = {};
      for (const owner of owners) for (const [id, count] of Object.entries(plays[owner])) counts[id] = (counts[id] || 0) + count;
      return Object.entries(counts).filter(([id]) => cards[id].kind === kind).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, limit).map(([id, count]) => `${cards[id].name} · ${count}`);
    });
    return { general: ranking([0, 1], 10), pair: jobs[0].bots.map(bot => ranking([jobs[0].bots.indexOf(bot)], 5)), easyStarts: stats.first === jobs[0].bots.indexOf('easy') };
  });
  await page.reload();
  await page.getByText('Tanda cancelada. Resultados parciales guardados en este navegador.', { exact: true }).waitFor();
  async function inspect(label, rankings, wide) {
    const groups = await page.locator('.top-cards > div').evaluateAll(elements => elements.map(group => {
      const rect = group.getBoundingClientRect();
      return { width: rect.width, parentWidth: group.parentElement.getBoundingClientRect().width,
        name: group.querySelector(':scope > strong')?.textContent,
        categories: [...group.querySelectorAll(':scope > ul > li')].map(category => {
          const box = category.getBoundingClientRect();
          return { title: category.querySelector(':scope > strong')?.textContent, items: [...category.querySelectorAll(':scope > ul > li')].map(item => item.querySelector('.top-card-count') ? `${item.querySelector('.top-card-name').textContent} · ${item.querySelector('.top-card-count').textContent}` : item.textContent.trim()), widths: [...category.querySelectorAll('.top-card-bar')].map(bar => parseFloat(bar.style.width)), x: box.x, y: box.y, right: box.right, bottom: box.bottom, fits: category.scrollWidth <= category.clientWidth };
        }), fits: group.scrollWidth <= group.clientWidth };
    }));
    assert.equal(groups.length, rankings.length, label);
    for (let i = 0; i < groups.length; i++) {
      const group = groups[i];
      assert.deepEqual(group.categories.map(c => c.title), ['Criaturas', 'Hechizos', 'Armamento'], label);
      assert.deepEqual(group.categories.map(c => c.items), rankings[i].map(items => items.length ? items : ['Sin cartas jugadas']), label);
      for (let j = 0; j < 3; j++) {
        const counts = rankings[i][j].map(item => Number(item.split(' · ').at(-1)));
        assert.deepEqual(group.categories[j].widths.map(width => Math.round(width * 10000)), counts.map(count => Math.round(count / counts[0] * 1000000)), `${label}: bar widths`);
      }
      assert.ok(group.fits && group.categories.every(c => c.fits), `${label}: overflow`);
      const [a, b, c] = group.categories;
      if (wide) assert.ok(a.right <= b.x && b.right <= c.x && Math.abs(a.y - b.y) < 1 && Math.abs(b.y - c.y) < 1, `${label}: categories not in separate columns`);
      else assert.ok(a.bottom <= b.y && b.bottom <= c.y, `${label}: categories do not stack`);
    }
    if (groups.length === 1 && wide) assert.ok(groups[0].width >= groups[0].parentWidth - 1, 'General must use available width');
    return groups;
  }
  async function inspectPolish(label) {
    const problems = await page.locator('.comparison').evaluate(comparison => {
      const problems = [];
      const ctx = document.createElement('canvas').getContext('2d');
      const luminance = color => {
        ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = color; ctx.fillRect(0, 0, 1, 1);
        const rgb = [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3).map(value => {
          value /= 255; return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
      };
      if (comparison.textContent.includes('Conteos de acciones, no una medida de fuerza ni de daño.')) problems.push('caption remains');
      for (const category of comparison.querySelectorAll('[data-top] > li')) {
        const style = getComputedStyle(category);
        if (parseFloat(style.paddingLeft) < 8 || parseFloat(style.borderLeftWidth) < 1) problems.push('category lacks padded border');
        const rows = [...category.querySelectorAll(':scope > ul > li')];
        for (let i = 0; i < rows.length; i++) {
          const row = rows[i], name = row.querySelector('.top-card-name'), track = row.querySelector('.top-card-track'), count = row.querySelector('.top-card-count');
          if (!track) continue;
          if (!name || !count) { problems.push('name and count lack separate elements'); continue; }
          const n = name.getBoundingClientRect(), t = track.getBoundingClientRect(), c = count.getBoundingClientRect(), r = row.getBoundingClientRect();
          if (n.bottom > t.top || t.right > c.left || Math.abs((t.top + t.bottom - c.top - c.bottom) / 2) > 1 || Math.abs(c.right - r.right) > 1 || count.scrollWidth > count.clientWidth) problems.push('name, track or count misplaced or clipped');
          if (row.textContent.trim().replace(/\s+/g, ' ') !== `${name.textContent} ${count.textContent}`) problems.push('count repeated or missing from reading order');
          const foreground = luminance(getComputedStyle(count).color), background = luminance(style.backgroundColor);
          if ((Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05) < 4.5) problems.push('count lacks contrast');
          if (getComputedStyle(count).fontVariantNumeric !== 'tabular-nums' || track.getAttribute('aria-hidden') !== 'true') problems.push('count not tabular or track not decorative');
          if (i && row.getBoundingClientRect().top - rows[i - 1].getBoundingClientRect().bottom < 8) problems.push('rows lack spacing');
        }
      }
      return [...new Set(problems)];
    });
    assert.deepEqual(problems, [], label);
  }
  await page.locator('#pair').selectOption('general');
  await inspectPolish('General wide polish');
  await inspect('General wide', [expected.general], true);
  await page.locator('#matrix button[data-a="easy"][data-b="medium"]').click();
  const pair = await inspect('Pair wide', expected.pair, true);
  assert.deepEqual(pair.map(group => group.name), ['Muy fácil', 'Medio']);
  const colors = await page.locator('.top-cards > div .top-card-bar').evaluateAll(bars => [getComputedStyle(bars[0]).backgroundColor, getComputedStyle(bars.at(-1)).backgroundColor]);
  assert.notEqual(colors[0], colors[1], 'Pair colors remain distinct');
  await page.locator('#starts').selectOption(expected.easyStarts ? 'no' : 'yes');
  await inspect('Filtered empty pair', [[[], [], []], [[], [], []]], true);
  await page.locator('#starts').selectOption('');
  await page.setViewportSize({ width: 1280, height: 900 });
  await inspectPolish('Pair desktop 1280 polish');
  await inspect('Pair desktop 1280', expected.pair, true);
  await page.locator('#pair').selectOption('general');
  await inspect('General desktop 1280', [expected.general], true);
  await page.locator('#matrix button[data-a="easy"][data-b="medium"]').click();
  await page.setViewportSize({ width: 375, height: 900 });
  await inspectPolish('Pair mobile polish');
  await inspect('Pair mobile', expected.pair, false);
  await page.locator('#pair').selectOption('general');
  await inspect('General mobile', [expected.general], false);
  return 'PASS: General and pair headings, rankings, desktop columns, mobile stacking and overflow';
  } finally {
    await context.close();
  }
};
