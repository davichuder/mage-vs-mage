async (suppliedPage, baseUrl = 'http://127.0.0.1:5175') => {
  const context = await suppliedPage.context().browser().newContext();
  const page = await context.newPage();
  try {
  await page.goto(new URL('/lab.html', baseUrl).href);
  await page.locator('select[name="mode"]').selectOption('pair');
  await page.locator('select[name="botA"]').selectOption('easy');
  await page.locator('select[name="botB"]').selectOption('easy');
  await page.locator('select[name="size"]').selectOption('9604');
  await page.locator('select[name="workers"]').selectOption('1');
  const metrics = ['turns', 'summoned', 'destroyed', 'health', 'sanity', 'spells', 'equipment', 'scraps', 'discards'];
  const labels = ['Turnos de partida', 'Criaturas invocadas', 'Criaturas propias destruidas', 'Vida final', 'Cordura final', 'Hechizos lanzados', 'Armamentos jugados', 'Desguaces', 'Descartes de limpieza'];
  const rates = ['spells10', 'equipment10', 'scraps10', 'discards10'];
  const checkCards = async view => {
    const ids = await page.locator('.metric-card [data-summary]').evaluateAll(nodes => nodes.map(node => node.dataset.summary));
    const headings = await page.locator('.metric-card h4').allTextContents();
    const rateCharts = await page.locator(rates.map(id => `[data-chart="${id}"], [data-chart="${id}-box"], [data-chart="${id}-histogram"]`).join(', ')).count();
    if (JSON.stringify(ids) !== JSON.stringify(metrics) || JSON.stringify(headings) !== JSON.stringify([...labels, 'Victorias por vida o por cordura', 'Turno del primer daño al mago rival', 'Presencia en el tablero']) || rateCharts) throw Error(`Unexpected ${view} cards: ${JSON.stringify({ ids, headings, rateCharts })}`);
  };
  await page.waitForFunction(() => !document.querySelector('#setup button[type="submit"]').disabled);
  const seed = async mirror => page.evaluate(async mirror => {
    const { withLabDatabase, writeLab, labRevision } = await import('/src/game/lab-storage.ts');
    const { planBatch, seededRng } = await import('/src/game/simulation.ts');
    const { createGame } = await import('/src/game/engine.ts');
    const { createMatchStats, matchSnapshot } = await import('/src/game/statistics.ts');
    const config = { gamesPerPair: 30, seed: 42, bots: ['easy', mirror ? 'easy' : 'medium'] };
    const jobs = planBatch(config);
    const batch = { id: 'chart-fixture', revision: labRevision, config, total: jobs.length, state: 'cancelled' };
    await withLabDatabase(async db => {
      await writeLab(db, { replace: true, batch });
      for (const job of jobs.slice(0, 3)) {
        const game = createGame('bot', seededRng(job.seed), job.bots);
        const stats = createMatchStats(game);
        stats.first = job.index % 2;
        game.winner = job.index % 2;
        game.turn = 8 + job.index;
        game.players[0].turns = 4;
        game.players[1].turns = 5;
        stats.cardActions = [
          { spells: 2 + job.index, equipment: 3, scraps: 4, discards: 5, plays: {} },
          { spells: 6, equipment: 7 + job.index, scraps: 8, discards: 9, plays: {} },
        ];
        await writeLab(db, { record: { ...job, status: 'completed', snapshot: matchSnapshot(game, stats) } });
      }
    });
  }, mirror);
  await seed(false);
  const stored = () => page.evaluate(async () => {
    const { withLabDatabase, readLab } = await import('/src/game/lab-storage.ts');
    return withLabDatabase(readLab);
  });
  const before = await stored();
  await page.reload();
  await page.getByText('Tanda cancelada. Resultados parciales guardados en este navegador.', { exact: true }).waitFor();
  const report = async () => {
    const views = {}, unwanted = {};
    const pair = await page.locator('#pair option:not([value="general"])').first().getAttribute('value');
    for (const [name, selection, starts] of [['general', 'general', ''], ['pair', pair, ''], ['starter', pair, 'yes'], ['responder', pair, 'no']]) {
      await page.locator('#pair').selectOption(selection);
      if (starts) await page.locator('#starts').selectOption(starts);
      const result = await page.evaluate(metrics => {
        const exact = document.querySelector('#exact').cloneNode(true);
        const rateLabels = ['Hechizos', 'Armamentos', 'Desguaces', 'Descartes'].map(label => `${label} por 10 turnos propios`);
        const rateRows = [...exact.querySelectorAll('tbody tr')].filter(row => rateLabels.includes(row.querySelector('th')?.textContent));
        const unwanted = rateRows.map(row => row.querySelector('th').textContent);
        rateRows.forEach(row => row.remove());
        return { unwanted, view: {
          summaries: metrics.map(id => document.querySelector(`[data-summary="${id}"]`).textContent),
          exact: exact.textContent,
          score: document.querySelector('[data-score]').textContent,
          roles: [...document.querySelectorAll('[data-role-score]')].map(node => node.innerText),
          filter: [document.querySelector('#pair').value, document.querySelector('#starts').value, document.querySelector('#view-filter').hidden],
        } };
      }, metrics);
      views[name] = result.view;
      unwanted[name] = result.unwanted;
    }
    return { views, unwanted };
  };
  const seeded = await report();
  const digest = await page.evaluate(async value => {
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(value)));
    return [...new Uint8Array(bytes)].map(byte => byte.toString(16).padStart(2, '0')).join('');
  }, seeded.views);
  // Baseline with only the four unwanted rows removed from each exact table.
  if (digest !== '9d3a8a020c182a150e8c0789f009c9a116e2f33d06d7f1f1534a6d07cd2f8672') throw Error(`Projected pair report changed: ${digest}`);
  await page.reload();
  await page.getByText('Tanda cancelada. Resultados parciales guardados en este navegador.', { exact: true }).waitFor();
  if (JSON.stringify(await stored()) !== JSON.stringify(before) || JSON.stringify(await report()) !== JSON.stringify(seeded)) throw Error('Pair report or saved data changed on reload');
  await seed(true);
  const mirrorBefore = await stored();
  await page.reload();
  await page.getByText('Tanda cancelada. Resultados parciales guardados en este navegador.', { exact: true }).waitFor();
  const mirror = await report();
  const mirrorDigest = await page.evaluate(async value => {
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(value)));
    return [...new Uint8Array(bytes)].map(byte => byte.toString(16).padStart(2, '0')).join('');
  }, mirror.views);
  if (mirrorDigest !== '331fd9bf009cd38ce6d827eb99997eba4a5810ce04411979be45a10398e3f8f0') throw Error(`Projected mirror report changed: ${mirrorDigest}`);
  const unwanted = { pair: seeded.unwanted, mirror: mirror.unwanted };
  if (Object.values(unwanted).some(views => Object.values(views).some(rows => rows.length))) throw Error(`Unwanted exact rows: ${JSON.stringify(unwanted)}`);
  await page.reload();
  await page.getByText('Tanda cancelada. Resultados parciales guardados en este navegador.', { exact: true }).waitFor();
  if (JSON.stringify(await stored()) !== JSON.stringify(mirrorBefore) || JSON.stringify(await report()) !== JSON.stringify(mirror)) throw Error('Mirror report or saved data changed on reload');
  await seed(false);
  await page.reload();
  await page.getByText('Tanda cancelada. Resultados parciales guardados en este navegador.', { exact: true }).waitFor();
  if (JSON.stringify(await stored()) !== JSON.stringify(before) || JSON.stringify(await report()) !== JSON.stringify(seeded)) throw Error('Seeded report or saved data changed on reload');
  for (const starts of ['', 'yes', 'no']) {
    await page.locator('#starts').selectOption(starts);
    await checkCards(`seeded pair ${starts || 'both'}`);
  }
  await page.locator('#pair').selectOption('general');
  await checkCards('seeded general');
  await page.evaluate(async () => {
    const { withLabDatabase, writeLab } = await import('/src/game/lab-storage.ts');
    await withLabDatabase(db => writeLab(db, { replace: true }));
  });
  await page.reload();
  await page.locator('select[name="mode"]').selectOption('pair');
  await page.locator('select[name="botA"]').selectOption('easy');
  await page.locator('select[name="botB"]').selectOption('easy');
  await page.locator('select[name="size"]').selectOption('9604');
  await page.locator('select[name="workers"]').selectOption('1');
  const visibleCharts = async view => {
    await checkCards(view);
    const problems = await page.evaluate(() => {
      const style = getComputedStyle(document.querySelector('#results'));
      const colors = ['primary', 'secondary'].map(name => style.getPropertyValue(`--color-${name}`).trim());
      return [...document.querySelectorAll('.metric-card')].filter(card => card.querySelector('[data-summary]')).flatMap(card => {
        const metric = card.querySelector('[data-summary]').dataset.summary;
        return [metric, `${metric}-box`, `${metric}-histogram`].flatMap(id => {
          const host = card.querySelector(`[data-chart="${id}"]`);
          const svg = host.querySelector('svg');
          const rect = host.getBoundingClientRect();
          const drawable = svg && [...svg.querySelectorAll('path[d]')].some(path => {
            const bounds = path.getBoundingClientRect();
            return bounds.height > 0 && colors.includes(path.getAttribute(id.endsWith('-box') ? 'stroke' : 'fill'));
          });
          const labels = id.endsWith('-histogram') ? [...svg?.querySelectorAll('text') ?? []].map(text => text.textContent).filter(text => /^[[(]/.test(text)) : [];
          const integerLabels = !id.endsWith('-histogram') || (labels.length > 0 && labels.every(text => /^\[-?\d+, -?\d+[)\]]$/.test(text)) && card.querySelector('[data-histogram-caption]')?.textContent === 'Histograma');
          const title = host.previousElementSibling, legend = host.nextElementSibling;
          const boxOrder = !id.endsWith('-box') || (title?.textContent === 'Diagrama de caja' && legend?.textContent.startsWith('Rango intercuartílico (IQR):') && title.getBoundingClientRect().height > 0 && legend.getBoundingClientRect().height > 0 && title.getBoundingClientRect().bottom <= rect.top && rect.bottom <= legend.getBoundingClientRect().top);
          return !host.closest('details') && rect.width > 0 && rect.height > 0 && rect.right <= card.getBoundingClientRect().right && drawable && integerLabels && boxOrder ? [] : [id];
        });
      });
    });
    if (problems.length) throw Error(`Invisible or undrawable ${view} charts: ${problems.join(', ')}`);
  };
  await page.waitForFunction(() => !document.querySelector('#setup button[type="submit"]').disabled);
  await checkCards('empty');
  const empty = await page.evaluate(() => [...document.querySelectorAll('.metric-card')].filter(card => card.querySelector('[data-summary]')).flatMap(card => {
    const metric = card.querySelector('[data-summary]').dataset.summary;
    return [metric, `${metric}-box`, `${metric}-histogram`].filter(id => {
      const host = card.querySelector(`[data-chart="${id}"]`);
      return host.closest('details') || !host.querySelector('.chart-empty') || !host.getBoundingClientRect().width;
    });
  }));
  if (empty.length) throw Error(`Unexpected empty charts: ${empty.join(', ')}`);
  await page.locator('#pair').selectOption({ index: 0 });
  await checkCards('empty pair');
  await page.locator('#pair').selectOption('general');
  await page.evaluate(() => {
    const counts = document.querySelector('#counts');
    const pair = document.querySelector('#pair');
    const cancel = document.querySelector('#cancel');
    const selectors = ['[data-chart="turns"]', '[data-chart="trend"]', '[data-chart="turns-histogram"]'];
    let nodes;
    const observer = new MutationObserver(() => {
      if (pair.value === 'general' || cancel.disabled) return;
      const completed = Number(document.querySelector('#count-completed').textContent);
      if (completed === 0 && !nodes) nodes = selectors.map(selector => document.querySelector(selector));
      if (!window.probeReady || completed < 3 || !document.querySelector('[data-chart="trend"] svg path[d]')) return;
      observer.disconnect();
      window.reportProbe = {
        stable: !!nodes && nodes.every((node, i) => node === document.querySelector(selectors[i])),
        completed,
        processed: Number(document.querySelector('#count-processed').textContent),
        total: Number(document.querySelector('#count-total').textContent),
      };
      if (window.reportProbe.processed < window.reportProbe.total) cancel.click();
    });
    observer.observe(counts, { childList: true, subtree: true });
    observer.observe(document.querySelector('#results'), { childList: true, subtree: true, attributes: true, attributeFilter: ['d'] });
  });
  await page.getByRole('button', { name: 'Iniciar simulación' }).click();
  await page.waitForFunction(() => Number(document.querySelector('#count-completed').textContent) >= 3);
  await visibleCharts('pair');
  await page.evaluate(() => { window.probeReady = true; });
  await page.waitForFunction(() => window.reportProbe);
  const live = await page.evaluate(() => window.reportProbe);
  if (!live.stable || live.completed < 3 || live.processed >= live.total) throw Error(`Report changed during streaming: ${JSON.stringify(live)}`);
  await page.waitForFunction(() => !document.querySelector('#setup button[type="submit"]').disabled);
  const snapshot = () => page.evaluate(() => ({
    status: document.querySelector('#status').textContent,
    counts: Object.fromEntries(['processed', 'completed', 'failed', 'limited', 'cancelled', 'total'].map(id =>
      [id, Number(document.querySelector(`#count-${id}`).textContent)])),
  }));
  const terminal = await snapshot();
  const { processed, completed, failed, limited, cancelled, total } = terminal.counts;
  if (terminal.status !== 'Tanda cancelada. Resultados parciales guardados en este navegador.' ||
      !Object.values(terminal.counts).every(n => Number.isInteger(n) && n >= 0) ||
      total !== live.total || processed < live.processed || completed < live.completed || processed >= total ||
      completed + failed + limited + cancelled !== processed) {
    throw Error(`Unexpected cancellation: ${JSON.stringify({ live, terminal })}`);
  }
  await page.locator('#starts').selectOption('yes');
  if (await page.locator('#starts').inputValue() !== 'yes' || await page.locator('#pair').inputValue() !== '0') throw Error('Pair or start filter was not selected');
  await page.locator('#pair').selectOption('general');
  await visibleCharts('general');
  await page.setViewportSize({ width: 375, height: 800 });
  await visibleCharts('general narrow');
  const summary = await page.evaluate(() => {
    const completed = Number(document.querySelector('#count-completed').textContent);
    const n = metric => Number(document.querySelector(`[data-summary="${metric}"]`).textContent.match(/n=(\d+)/)?.[1]);
    return {
      duration: n('turns') === completed,
      players: n('health') === completed * 2,
      reset: document.querySelector('#pair').value === 'general' && document.querySelector('#starts').value === '' && document.querySelector('#view-filter').hidden,
      charts: document.querySelectorAll('.metric-card').length === 12 && ['trend', 'turns', 'turns-box', 'turns-histogram'].every(id =>
        document.querySelector(`[data-chart="${id}"] svg path[d]`)?.getAttribute('d')?.length > 0),
    };
  });
  if (!Object.values(summary).every(Boolean)) throw Error(`Unexpected General report: ${JSON.stringify(summary)}`);
  await page.reload();
  await page.waitForFunction(() => document.querySelector('#status').textContent === 'Tanda cancelada. Resultados parciales guardados en este navegador.');
  const restored = await snapshot();
  if (JSON.stringify(restored) !== JSON.stringify(terminal)) throw Error(`Cancellation did not survive reload: ${JSON.stringify({ terminal, restored })}`);
  return { live, terminal, summary, restored };
  } finally { await context.close(); }
};
