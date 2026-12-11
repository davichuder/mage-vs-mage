async (suppliedPage, baseUrl = 'http://127.0.0.1:5175') => {
  const context = await suppliedPage.context().browser().newContext({ viewport: suppliedPage.viewportSize() });
  const page = await context.newPage();
  try {
    await page.goto(new URL('/lab.html', baseUrl).href);
    await page.evaluate(async () => {
      const { withLabDatabase, writeLab, labRevision } = await import('/src/game/lab-storage.ts');
      const { planBatch, seededRng } = await import('/src/game/simulation.ts');
      const { createGame } = await import('/src/game/engine.ts');
      const { createMatchStats, matchSnapshot } = await import('/src/game/statistics.ts');
      const config = { gamesPerPair: 30, seed: 42, bots: ['easy', 'medium'] };
      const jobs = planBatch(config);
      await withLabDatabase(async db => {
        await writeLab(db, { replace: true, batch: { id: 'metrics', revision: labRevision, config, total: jobs.length, state: 'cancelled' } });
        for (const job of jobs.slice(0, 3)) {
          const game = createGame('bot', seededRng(job.seed), job.bots);
          game.winner = 0; game.phase = 'finished'; game.turn = 8;
          if (job.index === 2) game.players[1].sanity = 0; else game.players[1].health = 0;
          const snapshot = matchSnapshot(game, createMatchStats(game));
          if (job.index !== 0) snapshot.telemetry = { firstDamageTurn: [job.index === 1 ? 3 : null, null], presence: [{ sum: 0, samples: 2 }, { sum: 4, samples: 2 }], winReason: job.index === 1 ? 'health' : 'sanity' };
          await writeLab(db, { record: { ...job, status: 'completed', snapshot } });
        }
      });
    });
    await page.reload();
    await page.getByText('Tanda cancelada. Resultados parciales guardados en este navegador.', { exact: true }).waitFor();
    const headings = await page.locator('.metric-grid > .metric-card > h4').allTextContents();
    const expected = ['Turnos de partida', 'Criaturas invocadas', 'Criaturas propias destruidas', 'Vida final', 'Cordura final', 'Hechizos lanzados', 'Armamentos jugados', 'Desguaces', 'Descartes de limpieza', 'Resultados por motivo', 'Turno del primer daño al mago rival', 'Presencia en el tablero'];
    if (JSON.stringify(headings) !== JSON.stringify(expected) || await page.locator('.metric-card').count() !== 12) throw Error(`Expected 12 direct metric grid cards in order: ${JSON.stringify(headings)}`);
    const titleInsets = await page.locator('.metric-grid > .metric-card').evaluateAll(cards => cards.map(card => ({ title: card.querySelector('h4').textContent, inset: card.querySelector('h4').getBoundingClientRect().top - card.getBoundingClientRect().top })));
    if (titleInsets.some(item => Math.abs(item.inset - titleInsets[0].inset) > 1)) throw Error(`Metric title insets differ: ${JSON.stringify(titleInsets)}`);
    await page.locator('#pair').selectOption('general');
    const checkTileInsets = async (count) => {
      const insets = await page.locator('.top-cards [data-top] > li').evaluateAll(tiles => tiles.map(tile => ({ title: tile.querySelector(':scope > strong').textContent, inset: tile.querySelector(':scope > strong').getBoundingClientRect().top - tile.getBoundingClientRect().top })));
      if (insets.length !== count || insets.some(tile => Math.abs(tile.inset - titleInsets[0].inset) > 1)) throw Error(`Metric and top-card title insets differ: ${JSON.stringify({ metric: titleInsets[0].inset, tiles: insets })}`);
      return insets;
    };
    const tileInsets = await checkTileInsets(3);
    const report = async () => page.evaluate(() => Object.fromEntries(['reasons', 'firstDamage', 'presence'].map(id => [id, document.querySelector(id === 'reasons' ? '[data-reasons]' : `[data-telemetry="${id}"]`).textContent])));
    const stored = () => page.evaluate(async () => { const { withLabDatabase, readLab } = await import('/src/game/lab-storage.ts'); return withLabDatabase(readLab); });
    const before = await stored();
    const assertReasons = async (expected) => {
      const actual = await page.locator('[data-reasons]').evaluate(host => ({
        lanes: [...host.querySelectorAll('[data-reason-lane]')].map(lane => ({ label: lane.dataset.reasonLane, text: lane.textContent, laneWidth: lane.getBoundingClientRect().width, rows: [...lane.querySelectorAll('[data-reason-row]')].map(row => { const track = row.querySelector('.reason-track').getBoundingClientRect(), rect = row.getBoundingClientRect(); return { label: row.dataset.reasonRow, text: row.textContent, width: row.querySelector('[data-reason-bar]')?.style.width, top: rect.top, bottom: rect.bottom, trackWidth: track.width }; }) })),
        overflow: host.scrollWidth > host.clientWidth,
      }));
      if (actual.overflow || actual.lanes.length !== expected.length) throw Error(`Missing labelled lanes or overflow: ${JSON.stringify(actual)}`);
      for (let i = 0; i < expected.length; i++) {
        const lane = actual.lanes[i], want = expected[i];
        if (lane.label !== want.label || (!want.rows.length && !lane.text.includes('Sin datos')) || lane.rows.length !== want.rows.length) throw Error(`Unexpected reason lane: ${JSON.stringify(actual)}`);
        for (let j = 0; j < want.rows.length; j++) {
          const row = lane.rows[j], [label, text, width] = want.rows[j];
          const denominator = want.rows.reduce((sum, item) => sum + Number(item[1].split(': ')[1]), 0);
          const displayedPercent = `${Number.parseFloat(width).toLocaleString('es', { maximumFractionDigits: 2 })} %`;
          if (row.label !== label || !row.text.includes(`${text}/${denominator}`) || !row.text.includes(displayedPercent) || row.width !== width) throw Error(`Unexpected reason row: ${JSON.stringify(actual)}`);
          const gap = j ? row.top - lane.rows[j - 1].bottom : null;
          const minGap = suppliedPage.viewportSize().width > 600 ? 24 : 12;
          if (Math.abs(row.trackWidth - lane.laneWidth) > 1 || (gap !== null && (gap < minGap || gap > 32))) throw Error(`Reason tracks must stack full-width with bounded spacing: ${JSON.stringify(actual)}`);
        }
      }
    };
    if (await page.locator('.reason-card > p').textContent() !== 'Partidas: porcentaje sobre motivos conocidos; victorias por bot: porcentaje sobre motivos conocidos de sus victorias.') throw Error('Reason percentage subtitle changed');
    const general = await report();
    await assertReasons([{ label: 'General', rows: [['Vida', 'Vida: 1', '50%'], ['Cordura', 'Cordura: 1', '50%'], ['Vida y cordura', 'Vida y cordura: 0', '0%'], ['Doble derrota', 'Doble derrota: 0', '0%']] }]);
    const geometry = await page.locator('[data-reasons]').evaluate(host => {
      const card = host.parentElement.getBoundingClientRect();
      const grid = document.querySelector('.metric-grid').getBoundingClientRect();
      const cards = [...document.querySelectorAll('.metric-grid > .metric-card')].map(item => item.getBoundingClientRect());
      const rows = [...host.querySelectorAll('[data-reason-row]')].map(row => {
        const rect = row.getBoundingClientRect(), track = row.querySelector('.reason-track').getBoundingClientRect(), bar = row.querySelector('[data-reason-bar]').getBoundingClientRect();
        return { x: rect.x, y: rect.y, width: rect.width, bottom: rect.bottom, trackWidth: track.width, ratio: bar.width / track.width };
      });
      const neighbors = cards.filter(rect => Math.abs(rect.top - card.top) < 1 && Math.abs(rect.x - card.x) > 1).map(rect => ({ x: rect.x, y: rect.y, width: rect.width, height: rect.height }));
      return { card: { x: card.x, y: card.y, width: card.width, height: card.height, bottom: card.bottom }, grid: { x: grid.x, width: grid.width, y: grid.y }, neighbors, rows, bottom: card.bottom - host.querySelector('[data-reason-row]:last-child').getBoundingClientRect().bottom, clip: { x: grid.x + scrollX, y: card.top + scrollY, width: grid.width, height: 600 } };
    });
    if (process.env.LAB_METRICS_SCREENSHOT) await page.screenshot({ path: process.env.LAB_METRICS_SCREENSHOT, fullPage: true, clip: geometry.clip });
    const expectedNeighbors = suppliedPage.viewportSize().width > 1050 ? 2 : suppliedPage.viewportSize().width > 600 ? 1 : 0;
    if (geometry.neighbors.length !== expectedNeighbors || geometry.neighbors.some(rect => Math.abs(rect.width - geometry.card.width) > 1 || Math.abs(rect.height - geometry.card.height) > 1) || (!expectedNeighbors && (Math.abs(geometry.card.width - geometry.grid.width) > 1 || geometry.bottom > 30))) throw Error(`Unexpected metric card grid geometry: ${JSON.stringify(geometry)}`);
    if (geometry.rows.some((row, i) => Math.abs(row.ratio - (i < 2 ? .5 : 0)) > .02)) throw Error(`Painted bar proportions wrong: ${JSON.stringify(geometry)}`);
    if (!general.reasons.includes('Vida: 1') || !general.reasons.includes('Cordura: 1') || !general.firstDamage.includes('Nunca causó daño: 3/4') || !general.presence.includes('4/6')) throw Error(`Unexpected mixed General: ${JSON.stringify(general)}`);
    const presenceCount = page.locator('[data-stat="presence-count"]');
    if (!await presenceCount.isVisible() || await presenceCount.innerText() !== 'Muestras (n): 4') throw Error(`Unexpected presence count: ${await presenceCount.textContent()}`);
    const presenceLabel = await page.locator('[data-chart="presence"]').evaluate(host => host.getAttribute('aria-label') || host.querySelector('svg')?.getAttribute('aria-label'));
    if (!/General: n=4, media 1(?:,|\.)/.test(presenceLabel || '')) throw Error(`Unexpected presence mean: ${presenceLabel}`);
    for (const id of ['firstDamage', 'presence']) for (const suffix of ['', '-box', '-histogram']) {
      const host = page.locator(`[data-chart="${id}${suffix}"]`);
      if (!await host.locator('svg').count() || !(await host.boundingBox())?.width) throw Error(`Missing chart ${id}${suffix}`);
    }
    await page.locator('#pair option:not([value="general"])').first().evaluate(option => { option.selected = true; option.parentElement.dispatchEvent(new Event('change')); });
    await checkTileInsets(6);
    const pair = await report();
    await assertReasons([{ label: 'Partidas', rows: [['Vida', 'Vida: 1', '50%'], ['Cordura', 'Cordura: 1', '50%'], ['Vida y cordura', 'Vida y cordura: 0', '0%'], ['Doble derrota', 'Doble derrota: 0', '0%']] }, { label: 'A: Muy fácil', rows: [] }, { label: 'B: Medio', rows: [['Vida', 'Vida: 1', '50%'], ['Cordura', 'Cordura: 1', '50%'], ['Vida y cordura', 'Vida y cordura: 0', '0%'], ['Doble derrota', 'Doble derrota: 0', '0%']] }]);
    const pairLanes = await page.locator('[data-reason-lane]').evaluateAll(lanes => lanes.map(lane => ({ label: lane.dataset.reasonLane, text: lane.textContent })));
    if (pairLanes.length !== 3 || pairLanes[0].label !== 'Partidas' || !pairLanes[1].label.startsWith('A:') || !pairLanes[2].label.startsWith('B:') || !pairLanes.some(lane => lane.text.includes('Sin datos'))) throw Error(`Unexpected matchup lanes: ${JSON.stringify(pairLanes)}`);
    if (!pair.firstDamage.includes('A:') || !pair.firstDamage.includes('B:')) throw Error(`Missing pair sides: ${JSON.stringify(pair)}`);
    await page.locator('#starts').selectOption('yes');
    const filtered = await report();
    await assertReasons([{ label: 'Partidas', rows: [['Vida', 'Vida: 0', '0%'], ['Cordura', 'Cordura: 1', '100%'], ['Vida y cordura', 'Vida y cordura: 0', '0%'], ['Doble derrota', 'Doble derrota: 0', '0%']] }, { label: 'A: Muy fácil', rows: [] }, { label: 'B: Medio', rows: [['Vida', 'Vida: 0', '0%'], ['Cordura', 'Cordura: 1', '100%'], ['Vida y cordura', 'Vida y cordura: 0', '0%'], ['Doble derrota', 'Doble derrota: 0', '0%']] }]);
    if (JSON.stringify(filtered) === JSON.stringify(pair)) throw Error('Role filter did not affect metrics');
    await page.reload();
    await page.getByText('Tanda cancelada. Resultados parciales guardados en este navegador.', { exact: true }).waitFor();
    await page.locator('#pair').selectOption('general');
    if (JSON.stringify(await report()) !== JSON.stringify(general) || JSON.stringify(await stored()) !== JSON.stringify(before)) throw Error('Metrics or stored data changed after reload');
    await page.evaluate(async () => {
      const { withLabDatabase, readLab, writeLab } = await import('/src/game/lab-storage.ts');
      await withLabDatabase(async db => {
        const saved = await readLab(db);
        saved.batch.config.bots = ['easy', 'easy'];
        await writeLab(db, { replace: true, batch: saved.batch });
        for (const record of saved.records) {
          record.bots = ['easy', 'easy'];
          if (record.snapshot.telemetry) {
            record.snapshot.telemetry.winReason = record.index === 1 ? 'both' : 'double-defeat';
            record.snapshot.players[1].health = 0; record.snapshot.players[1].sanity = 0;
            if (record.index !== 1) { delete record.snapshot.winner; record.snapshot.players[0].health = 0; }
            record.snapshot.telemetry.presence[0] = { sum: 0, samples: 0 };
          }
          await writeLab(db, { record });
        }
      });
    });
    await page.reload();
    await page.getByText('Tanda cancelada. Resultados parciales guardados en este navegador.', { exact: true }).waitFor();
    await page.locator('#pair').selectOption('general');
    const mirrorGeneral = await report();
    const mirrorScore = await page.locator('[data-score]').textContent();
    if (!mirrorScore.startsWith('3 partidas completadas · 4 observaciones de jugador. La duración cuenta una vez por partida con ganador.')) throw Error(`Unexpected mirror General score: ${mirrorScore}`);
    await assertReasons([{ label: 'General', rows: [['Vida', 'Vida: 0', '0%'], ['Cordura', 'Cordura: 0', '0%'], ['Vida y cordura', 'Vida y cordura: 1', '50%'], ['Doble derrota', 'Doble derrota: 1', '50%']] }]);
    if (!mirrorGeneral.reasons.includes('Vida y cordura: 1') || !mirrorGeneral.reasons.includes('Doble derrota: 1') || !mirrorGeneral.presence.includes('cobertura 1/4')) throw Error(`Unexpected mirror General: ${JSON.stringify(mirrorGeneral)}`);
    await page.locator('#pair option:not([value="general"])').first().evaluate(option => { option.selected = true; option.parentElement.dispatchEvent(new Event('change')); });
    const mirror = await report();
    await assertReasons([{ label: 'Partidas', rows: [['Vida', 'Vida: 0', '0%'], ['Cordura', 'Cordura: 0', '0%'], ['Vida y cordura', 'Vida y cordura: 1', '50%'], ['Doble derrota', 'Doble derrota: 1', '50%']] }, { label: 'A: Muy fácil (comienza)', rows: [['Vida', 'Vida: 0', '0%'], ['Cordura', 'Cordura: 0', '0%'], ['Vida y cordura', 'Vida y cordura: 1', '100%'], ['Doble derrota', 'Doble derrota: 0', '0%']] }, { label: 'B: Muy fácil (responde)', rows: [] }]);
    if (!mirror.reasons.includes('A:') || !mirror.reasons.includes('B:') || !mirror.presence.includes('cobertura 1/2')) throw Error(`Unexpected mirror split: ${JSON.stringify(mirror)}`);
    await page.locator('#starts').selectOption('yes');
    const mirrorFiltered = await report();
    if (JSON.stringify(mirrorFiltered) !== JSON.stringify(mirror)) throw Error('Mirror starter orientation changed');
    await page.locator('#starts').selectOption('no');
    if (JSON.stringify(await report()) === JSON.stringify(mirror)) throw Error('Mirror responder orientation did not reverse metrics');
    await page.evaluate(async () => {
      const { withLabDatabase, readLab, writeLab } = await import('/src/game/lab-storage.ts');
      await withLabDatabase(async db => {
        const saved = await readLab(db);
        await writeLab(db, { replace: true, batch: saved.batch });
        for (const record of saved.records) { delete record.snapshot.telemetry; await writeLab(db, { record }); }
      });
    });
    await page.reload();
    await page.getByText('Tanda cancelada. Resultados parciales guardados en este navegador.', { exact: true }).waitFor();
    await page.locator('#pair').selectOption('general');
    const old = await report();
    await assertReasons([{ label: 'General', rows: [] }]);
    if (!Object.values(old).every(value => value.includes('Sin datos')) || !old.firstDamage.includes('0/0 medidos') || !old.presence.includes('cobertura 0/4')) throw Error(`Unexpected old data: ${JSON.stringify(old)}`);
    return { geometry, titleInsets, tileInsets, headings, general, pair, filtered, mirrorGeneral, mirror, old };
  } finally { await context.close(); }
};
