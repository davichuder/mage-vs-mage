// Run against the local Vite server in an isolated Playwright browser context.
async (page, baseUrl = 'http://127.0.0.1:5175') => {
  const context = await page.context().browser().newContext();
  const p = await context.newPage();
  const check = (ok, message) => { if (!ok) throw Error(message); };
  const restore = async kind => {
    await p.evaluate(async kind => {
      const { withLabDatabase, writeLab, labRevision } = await import('/src/game/lab-storage.ts');
      const { planBatch, seededRng } = await import('/src/game/simulation.ts');
      const { createGame } = await import('/src/game/engine.ts');
      const { createMatchStats, matchSnapshot } = await import('/src/game/statistics.ts');
      const config = { gamesPerPair: 30, seed: 42, ...(kind === 'all' ? {} : { bots: kind === 'pair' ? ['easy', 'medium'] : ['easy', 'easy'] }) };
      const jobs = planBatch(config);
      const batch = { id: `scope-${kind}`, revision: labRevision, config, total: jobs.length, state: 'cancelled' };
      const count = kind === 'pair' ? 4 : kind === 'mirror' ? 3 : 0;
      await withLabDatabase(async db => {
        await writeLab(db, { replace: true, batch });
        for (const job of jobs.slice(0, count)) {
          const bots = kind === 'pair' ? (job.index % 2 ? ['medium', 'easy'] : ['easy', 'medium']) : job.bots;
          const game = createGame('bot', seededRng(job.seed), bots);
          const stats = createMatchStats(game);
          if (kind === 'pair') stats.first = job.index === 1 ? bots.indexOf('medium') : bots.indexOf('easy');
          if (kind === 'mirror') stats.first = job.index % 2;
          // Pair: easy wins the first three games. Mirror: starter wins once,
          // responder wins once. The last record is always an excluded failure.
          game.winner = kind === 'pair' ? bots.indexOf('easy') : job.index === 0 ? stats.first : 1 - stats.first;
          game.phase = 'finished';
          stats.cardActions[bots.indexOf('easy')].plays = { C01: 2, C02: 1 };
          const snapshot = matchSnapshot(game, stats);
          await writeLab(db, { record: { ...job, bots, status: job.index === count - 1 ? 'failed' : 'completed', snapshot } });
        }
      });
    }, kind);
    await p.reload();
    await p.getByText('Tanda cancelada. Resultados parciales guardados en este navegador.', { exact: true }).waitFor();
  };
  const scope = () => p.evaluate(() => ({
    options: [...document.querySelectorAll('#pair option')].map(option => ({ value: option.value, text: option.textContent.trim() })),
    buttons: [...document.querySelectorAll('#matrix button[data-pair]')].map(button => ({ a: button.dataset.a, b: button.dataset.b, text: button.innerText })),
  }));
  const scores = async expected => {
    for (const [role, bots] of Object.entries(expected)) {
      const section = p.locator(`[data-role-score="${role}"]`);
      check(await section.count() === 1 && await section.isVisible(), `${role}: missing visible role section`);
      const rows = section.locator('[data-bot]');
      check(await rows.count() === Object.keys(bots).length, `${role}: wrong bot count`);
      for (const [bot, score] of Object.entries(bots)) {
        const row = section.locator(`[data-bot="${bot}"]`);
        check(await row.count() === 1 && await row.isVisible() && (await row.innerText()).includes(score), `${role} ${bot}: expected ${score}`);
      }
    }
  };
  const roleLayout = async (width, stacked = false) => {
    await p.setViewportSize({ width, height: 900 });
    await p.locator('.role-scores').evaluate((group, constrained) => { group.style.width = constrained ? '204px' : ''; }, stacked);
    const layout = await p.locator('.role-scores').evaluate(group => {
      const cards = [...group.querySelectorAll('[data-role-score]')];
      return cards.map(card => {
        const rect = card.getBoundingClientRect(), style = getComputedStyle(card);
        const textRects = [...card.querySelectorAll('h4, p, li')].flatMap(node => {
          const range = document.createRange(); range.selectNodeContents(node);
          return [...range.getClientRects()].map(line => ({ left: line.left, right: line.right }));
        });
        return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width,
          border: parseFloat(style.borderLeftWidth), borderStyle: style.borderLeftStyle, radius: parseFloat(style.borderTopLeftRadius),
          padding: parseFloat(style.paddingLeft), background: style.backgroundColor, parentBackground: getComputedStyle(card.parentElement).backgroundColor,
          overflow: card.scrollWidth > card.clientWidth + 1 || textRects.some(line => line.left < rect.left - 1 || line.right > rect.right + 1) };
      });
    });
    check(layout.length === 2, `${width}px: expected two role cards`);
    const [a, b] = layout;
    check(stacked ? b.top >= a.bottom - 1 : Math.abs(a.top - b.top) < 1 && b.left >= a.right && Math.abs(a.width - b.width) < 1, `${width}px: wrong role layout: ${JSON.stringify(layout)}`);
    for (const card of layout) check(card.border > 0 && card.borderStyle !== 'none' && card.radius > 0 && card.padding > 0 && card.background !== card.parentBackground && !card.overflow, `${width}px: role card boundary or content overflow: ${JSON.stringify(layout)}`);
    await p.locator('.role-scores').evaluate(group => { group.style.width = ''; });
  };
  try {
    await p.goto(new URL('/lab.html', baseUrl).href);
    await p.locator('#setup [type=submit]:enabled').waitFor();
    check(await p.locator('#position-filter, #side').count() === 0, 'Advanced position filter is still offered');
    await restore('pair');
    const pair = await scope();
    check(pair.options.length === 2 && pair.options.filter(option => option.value === 'general').length === 1 && pair.options.some(option => option.value !== 'general' && /fácil/i.test(option.text) && /medio/i.test(option.text)), `Pair options: ${JSON.stringify(pair)}`);
    check(pair.buttons.length === 2 && ['easy:medium', 'medium:easy'].every(key => pair.buttons.some(button => `${button.a}:${button.b}` === key)), `Pair matrix: ${JSON.stringify(pair)}`);
    check(pair.buttons.find(button => button.a === 'easy').text.includes('(2/2)') && pair.buttons.find(button => button.a === 'medium').text.includes('(0/1)'), `Pair matrix denominators: ${JSON.stringify(pair)}`);
    await p.locator('#matrix button[data-a="easy"][data-b="medium"]').click();
    await scores({ starter: { easy: '2/2', medium: '0/1' }, responder: { easy: '1/1', medium: '0/2' } });
    check(await p.getByRole('region', { name: 'Al comenzar' }).count() === 1 && await p.getByRole('region', { name: 'Al responder' }).count() === 1, 'Role labels disappeared');
    for (const [width, stacked] of [[1280, false], [375, false], [375, true]]) await roleLayout(width, stacked);
    await p.setViewportSize({ width: 1280, height: 900 });
    check(await p.locator('[data-top="0"] .top-card-bar').count() >= 2, 'Existing card ranking disappeared');
    check((await p.locator('[data-score]').innerText()).includes('3/3') && (await p.locator('[data-score]').innerText()).includes('0/3'), 'Default comparison must include both seats');
    await p.locator('#starts').selectOption('yes');
    check((await p.locator('[data-score]').innerText()).includes('2/2') && (await p.locator('[data-score]').innerText()).includes('0/2'), 'Starter filter did not retain its pair scores');
    await p.locator('#starts').selectOption('no');
    check((await p.locator('[data-score]').innerText()).includes('1/1') && (await p.locator('[data-score]').innerText()).includes('0/1'), 'Responder filter did not retain its pair scores');
    await p.locator('#pair').selectOption('general');
    check(await p.locator('#view-filter').isHidden() && await p.locator('#starts').inputValue() === '', 'General view did not reset starter filter');
    check(await p.locator('[data-role-score]').count() === 0, 'General view must not show role cards');
    await p.locator('#pair').selectOption(pair.options.find(option => option.value !== 'general').value);
    check((await p.locator('[data-score]').innerText()).includes('3/3'), 'Matchup selector did not restore both-seat comparison');
    await p.locator('#matrix button[data-a="medium"][data-b="easy"]').click();
    check((await p.locator('#pair option:checked').innerText()).includes('A: Medio'), 'Matrix orientation did not select reversed pair');
    await p.locator('#matrix button[data-a="easy"][data-b="medium"]').click();
    await p.locator('select[name="mode"]').selectOption('pair');
    await p.locator('select[name="botA"]').selectOption('medium');
    await p.locator('select[name="botB"]').selectOption('medium');
    await p.locator('select[name="mode"]').selectOption('all');
    check(JSON.stringify(await scope()) === JSON.stringify(pair), 'Setup changes rescoped the saved pair');
    await restore('mirror');
    const mirror = await scope();
    check(mirror.options.length === 2 && mirror.options.filter(option => option.value === 'general').length === 1 && mirror.options.some(option => option.value !== 'general' && /muy fácil/i.test(option.text)) && mirror.buttons.length === 1 && mirror.buttons[0].a === 'easy' && mirror.buttons[0].b === 'easy' && mirror.buttons[0].text.includes('(1/2)'), `Mirror scope: ${JSON.stringify(mirror)}`);
    await p.locator('#matrix button[data-a="easy"][data-b="easy"]').click();
    await scores({ starter: { easy: '1/2' }, responder: { easy: '1/2' } });
    check((await p.locator('[data-score]').innerText()).includes('2/4'), 'Mirror default must include both seats');
    await p.locator('#starts').selectOption('yes');
    check((await p.locator('[data-score]').innerText()).includes('1/2'), 'Mirror starter view did not split roles');
    await restore('all');
    const all = await scope();
    check(all.options.length === 16 && all.options.filter(option => option.value === 'general').length === 1 && all.buttons.length === 25 && new Set(all.buttons.map(button => `${button.a}:${button.b}`)).size === 25, `All scope: ${JSON.stringify(all)}`);
    const filterMeasurements = [];
    const filterErrors = [];
    for (const width of [1280, 375, 320]) {
      await p.setViewportSize({ width, height: 900 });
      for (const option of all.options) {
        await p.locator('#pair').selectOption(option.value);
        const measurement = await p.evaluate(() => {
          const pair = document.querySelector('#pair'), vista = document.querySelector('#starts');
          const rect = pair.getBoundingClientRect(), vistaRect = vista.getBoundingClientRect();
          const style = getComputedStyle(pair), canvas = document.createElement('canvas').getContext('2d');
          canvas.font = style.font;
          const text = pair.selectedOptions[0].textContent.trim();
          const textWidth = canvas.measureText(text).width;
          const arrowReserve = parseFloat(style.paddingRight);
          return { text, textWidth, available: pair.clientWidth - parseFloat(style.paddingLeft) - arrowReserve,
            arrowReserve, width: rect.width, vistaWidth: vistaRect.width,
            separate: vistaRect.width > 0 && (vistaRect.left >= rect.right - 1 || vistaRect.top >= rect.bottom - 1),
            pageOverflow: document.documentElement.scrollWidth > innerWidth + 1,
            filterOverflow: rect.left < 0 || rect.right > innerWidth || vistaRect.right > innerWidth };
        });
        filterMeasurements.push({ viewport: width, ...measurement });
        // The shared body has a 360px minimum; at 320px still check the filters themselves.
        if (measurement.textWidth > measurement.available + 1 || measurement.arrowReserve < 24 || measurement.filterOverflow || (width >= 375 && measurement.pageOverflow) || (option.value !== 'general' && (!measurement.separate || measurement.vistaWidth > 180)))
          filterErrors.push(`${width}px: ${JSON.stringify(measurement)}`);
      }
    }
    if (filterErrors.length) throw Error(filterErrors.join('\n'));
    return { pair, mirror, all, filterMeasurements };
  } finally { await context.close(); }
};
