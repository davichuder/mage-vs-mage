async (suppliedPage, baseUrl = 'http://127.0.0.1:5175', screenshotPath) => {
  const context = await suppliedPage.context().browser().newContext({ viewport: suppliedPage.viewportSize() });
  const page = await context.newPage();
  try {
    await page.goto(new URL('/lab.html', baseUrl).href);
    await page.waitForFunction(() => !document.querySelector('#setup button[type="submit"]').disabled);
    await page.evaluate(async () => {
      const { withLabDatabase, writeLab, labRevision } = await import('/src/game/lab-storage.ts');
      const { planBatch, seededRng } = await import('/src/game/simulation.ts');
      const { createGame } = await import('/src/game/engine.ts');
      const { createMatchStats, matchSnapshot } = await import('/src/game/statistics.ts');
      const config = { gamesPerPair: 30, seed: 42, bots: ['easy', 'medium'] };
      const jobs = planBatch(config), turns = [0, 1, 2, 3, 10, 10, 10, 10];
      await withLabDatabase(async db => {
        await writeLab(db, { replace: true, batch: { id: 'distribution-fixture', revision: labRevision, config, total: jobs.length, state: 'cancelled' } });
        for (const job of jobs.slice(0, 16)) {
          const game = createGame('bot', seededRng(job.seed), job.bots);
          game.winner = 0; game.turn = turns[job.index % turns.length];
          const stats = createMatchStats(game);
          if (job.index > 0) stats.telemetry = { firstDamageTurn: [null, null], presence: [{ sum: 0, samples: 2 }, { sum: 4, samples: 2 }] };
          await writeLab(db, { record: { ...job, status: 'completed', snapshot: matchSnapshot(game, stats) } });
        }
      });
    });
    await page.reload();
    await page.getByText('Tanda cancelada. Resultados parciales guardados en este navegador.', { exact: true }).waitFor();
    const inspect = () => page.evaluate(() => {
      const card = document.querySelector('[data-summary="turns"]').closest('.metric-card');
      const rect = el => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; };
      const parts = ['turns', 'turns-box', 'turns-histogram'].map(id => {
        const host = card.querySelector(`[data-chart="${id}"]`), stat = host.nextElementSibling;
        return { chart: rect(host), stat: rect(stat), text: stat.textContent, svg: !!host.querySelector('svg path[d]'), details: !!host.closest('details') };
      });
      return { card: rect(card), grid: rect(card.parentElement), parts, note: card.querySelector('[data-density]').textContent, summary: card.querySelector('[data-summary]').textContent, zeroStd: document.querySelector('[data-stat="summoned-std"]').textContent, zeroNote: document.querySelector('[data-density="summoned"]').textContent, presence: document.querySelector('[data-telemetry="presence"]').textContent, presenceStd: document.querySelector('[data-stat="presence-std"]').textContent, reason: !!document.querySelector('.reason-card [data-reasons]'), overflow: document.documentElement.scrollWidth > innerWidth };
    });
    await page.locator('#pair').selectOption('general');
    const general = await inspect();
    await page.setViewportSize({ width: 1000, height: 900 });
    const rowGeometry = await page.evaluate(() => ['firstDamage', 'presence'].map(id => {
      const host = document.querySelector(`[data-chart="${id}"]`);
      return { label: host.previousElementSibling.getBoundingClientRect().y, host: host.getBoundingClientRect().y };
    }));
    if (Math.abs(rowGeometry[0].label - rowGeometry[1].label) > 1 || Math.abs(rowGeometry[0].host - rowGeometry[1].host) > 1) throw Error(`Unaligned first-damage and presence: ${JSON.stringify(rowGeometry)}`);
    const layouts = [];
    for (const mode of ['general', 'pair']) {
      if (mode === 'pair') await page.locator('#pair option:not([value="general"])').first().evaluate(option => { option.selected = true; option.parentElement.dispatchEvent(new Event('change')); });
    for (const width of [1280, 1000, 650, 375]) {
      await page.setViewportSize({ width, height: 900 });
      const layout = await page.evaluate(() => {
        const cards = [...document.querySelectorAll('.metric-card')];
        const rows = cards.filter(card => !card.classList.contains('reason-card')).map(card => ({
          id: card.querySelector('[data-chart]').dataset.chart,
          top: card.getBoundingClientRect().top, left: card.getBoundingClientRect().left,
          titleLines: (() => { const range = document.createRange(); range.selectNodeContents(card.querySelector('h4')); return range.getClientRects().length; })(),
          points: [card.querySelector('h4'), ...[...card.querySelectorAll('[data-chart]')].flatMap(host => [host.previousElementSibling, host, host.nextElementSibling])].map(el => el.getBoundingClientRect().top),
          notes: [...card.querySelectorAll('[data-density], [data-telemetry]')].filter(el => !el.hidden && el.textContent.trim()).map(el => ({ text: el.textContent, top: el.getBoundingClientRect().top, last: card.querySelector('[data-chart$="-histogram"]').nextElementSibling.getBoundingClientRect().bottom })),
        }));
        return { rows, overflow: document.documentElement.scrollWidth > innerWidth, count: cards.length };
      });
      if (layout.count !== 12 || layout.overflow) throw Error(`Card count or overflow at ${width}: ${JSON.stringify(layout)}`);
      for (const a of layout.rows) {
        for (const note of a.notes) if (note.top < note.last - 1) throw Error(`Notice before charts ${mode}/${width}: ${JSON.stringify(a)}`);
        for (const b of layout.rows) if (a !== b && Math.abs(a.top - b.top) < 1 && a.points.some((y, i) => Math.abs(y - b.points[i]) > 1)) throw Error(`Unaligned row ${mode}/${width}: ${JSON.stringify({a,b})}`);
      }
      const damage = layout.rows.find(row => row.id === 'firstDamage'), presence = layout.rows.find(row => row.id === 'presence');
      if (!damage.notes.some(note => note.text.includes('Sin datos') && note.text.includes('Nunca causó daño') && note.text.includes('cobertura')) || !presence.notes.some(note => note.text.includes('cobertura')) || !presence.notes.some(note => note.text.includes('insuficiente o constante'))) throw Error(`Missing distinct notices ${mode}/${width}: ${JSON.stringify({damage,presence})}`);
      if (width === 650 && !(damage.titleLines > 1 && damage.top === presence.top && damage.left !== presence.left)) throw Error(`No wrapped adjacent title ${mode}: ${JSON.stringify({damage,presence})}`);
      if (width === 375 && new Set(layout.rows.map(row => Math.round(row.left))).size !== 1) throw Error(`Not single-column ${mode}: ${JSON.stringify(layout)}`);
      layouts.push({ mode, width, rows: layout.rows });
    }
    }
    await page.locator('#pair').selectOption('general');
    await page.setViewportSize({ width: 1000, height: 900 });
    if (screenshotPath) {
      const clip = await page.evaluate(() => { const a = document.querySelector('[data-chart="firstDamage"]').closest('.metric-card').getBoundingClientRect(), b = document.querySelector('[data-chart="presence"]').closest('.metric-card').getBoundingClientRect(); return { x: 0, y: Math.min(a.top, b.top) + scrollY, width: innerWidth, height: Math.max(a.bottom, b.bottom) - Math.min(a.top, b.top) }; });
      await page.screenshot({ path: screenshotPath, clip, fullPage: true });
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    const visible = await page.locator('[data-summary="turns"]').evaluate(node => {
      const card = node.closest('.metric-card'), tile = card.querySelector('.distribution-stat');
      return { summaryVisible: !!node.getClientRects().length, violin: card.querySelector('[data-chart="turns"]').previousElementSibling.textContent, box: card.querySelector('[data-chart="turns-box"]').previousElementSibling.textContent, note: card.querySelector('[data-density]').innerText, tile: getComputedStyle(tile).backgroundColor, page: getComputedStyle(document.body).backgroundColor };
    });
    if (visible.summaryVisible || visible.violin !== 'Distribución' || visible.box !== 'Diagrama de caja' || visible.note || visible.tile === visible.page) throw Error(`Redundant copy or indistinct tile: ${JSON.stringify(visible)}`);
    const geometry = async () => page.evaluate(() => {
      const read = id => {
        const host = document.querySelector(`[data-chart="${id}"]`), bounds = host.getBoundingClientRect();
        const ticks = [...host.querySelectorAll('svg text')].filter(node => /^\d+$/.test(node.textContent)).map(node => ({ value: Number(node.textContent), x: node.getBoundingClientRect().x + node.getBoundingClientRect().width / 2 - bounds.x }));
        const lines = [...host.querySelectorAll('svg path')].filter(node => node.getAttribute('stroke') && node.getAttribute('stroke') !== 'none' && !node.hasAttribute('stroke-dasharray')).map(node => { const r = node.getBoundingClientRect(); return { x: r.x + r.width / 2 - bounds.x, y: r.y + r.height / 2, width: r.width, height: r.height }; }).filter(r => r.width < 2 && r.height >= 15);
        return { ticks, lines, left: bounds.left, top: bounds.top, height: bounds.height };
      };
      return { violin: read('turns'), box: read('turns-box') };
    });
    await page.locator('[data-chart="turns"]').scrollIntoViewIfNeeded();
    const aligned = shape => shape.violin.ticks.length === shape.box.ticks.length && shape.violin.ticks.every((tick, i) => tick.value === shape.box.ticks[i].value && Math.abs(tick.x - shape.box.ticks[i].x) < 0.1);
    const shape = await geometry();
    const renderedStyle = await page.locator('[data-chart="turns"] svg').evaluate(svg => {
      const paths = [...svg.querySelectorAll('path')];
      const density = paths.filter(path => Number(getComputedStyle(path).fillOpacity) > 0 && Number(getComputedStyle(path).fillOpacity) < 1);
      const mean = paths.filter(path => path.getAttribute('stroke') && path.getAttribute('stroke') !== 'none' && !path.hasAttribute('stroke-dasharray')).filter(path => { const r = path.getBoundingClientRect(); return r.width < 2 && r.height >= 15; });
      return { density: density.map(path => Number(getComputedStyle(path).fillOpacity)), mean: mean.map(path => Number(path.getAttribute('stroke-width'))) };
    });
    if (renderedStyle.density.length !== 1 || !(renderedStyle.density[0] > 0 && renderedStyle.density[0] < 0.6) || renderedStyle.mean.length !== 1 || !(renderedStyle.mean[0] > 0 && renderedStyle.mean[0] < 4)) throw Error(`Rendered style not lighter/thinner: ${JSON.stringify(renderedStyle)}`);
    if (!aligned(shape)) throw Error(`Unaligned axes: ${JSON.stringify(shape)}`);
    const [first, last] = [shape.violin.ticks[0], shape.violin.ticks.at(-1)];
    const meanX = first.x + (5.75 - first.value) * (last.x - first.x) / (last.value - first.value);
    if (shape.violin.lines.length !== 1 || Math.abs(shape.violin.lines[0].x - meanX) > 1) throw Error(`Mean is not a vertical line at 5.75: ${JSON.stringify(shape)}`);
    await page.mouse.move(shape.violin.left + meanX, shape.violin.lines[0].y);
    await page.waitForTimeout(100);
    const meanTip = await page.locator('[data-chart="turns"]').innerText();
    if (!meanTip.includes('Media') || !meanTip.includes('5,75')) throw Error(`Mean tooltip: ${meanTip}`);
    await page.locator('[data-chart="turns-box"]').scrollIntoViewIfNeeded();
    const boxShape = (await geometry()).box;
    const medianX = first.x + (6.5 - first.value) * (last.x - first.x) / (last.value - first.value);
    await page.mouse.move(boxShape.left + medianX, boxShape.top + (12 + boxShape.height - 27) / 2);
    await page.waitForTimeout(100);
    const boxTip = await page.locator('[data-chart="turns-box"]').innerText();
    if (!/median/i.test(boxTip) || !boxTip.includes('6,5') || /\bmedia\b/i.test(boxTip)) throw Error(`Box tooltip: ${boxTip}`);
    if (!general.summary.includes('media 5,75, mediana 6,5') || !general.parts[0].text.includes('4,32') || !general.parts[1].text.includes('8,25') || !general.parts[2].text.includes('16') || general.note !== '') throw Error(`Incorrect statistics: ${JSON.stringify(general)}`);
    if (general.zeroStd !== 'Desvío estándar (DE): 0' || !general.zeroNote.includes('constante')) throw Error(`Constant zero is not measured: ${JSON.stringify(general)}`);
    if (!general.presence.includes('cobertura 30/32') || !general.reason) throw Error(`Mixed data coverage changed: ${JSON.stringify(general)}`);
    for (const part of general.parts) if (!part.svg || part.details || part.chart.width <= 0 || part.chart.right > general.card.right + 1 || part.stat.y < part.chart.bottom - 1 || part.stat.y > part.chart.bottom + 1) throw Error(`Chart or stat layout: ${JSON.stringify(general)}`);
    if (general.overflow) throw Error(`Page overflow: ${JSON.stringify(general)}`);
    await page.locator('#pair option:not([value="general"])').first().evaluate(option => { option.selected = true; option.parentElement.dispatchEvent(new Event('change')); });
    const pair = await inspect();
    const pairShape = await geometry();
    if (!aligned(pairShape) || pairShape.violin.lines.length !== 2) throw Error(`Pair axes or mean lanes: ${JSON.stringify(pairShape)}`);
    const pairDensity = await page.locator('[data-chart="turns"] svg path').evaluateAll(paths => paths.filter(path => Number(getComputedStyle(path).fillOpacity) > 0 && Number(getComputedStyle(path).fillOpacity) < 1).length);
    if (pairDensity !== 2) throw Error(`Expected dense A/B shapes: ${pairDensity}`);
    if (!pair.parts.every(part => part.text.includes('A:') && part.text.includes('B:'))) throw Error(`Missing group labels: ${JSON.stringify(pair)}`);
    const missing = await page.locator('[data-stat="firstDamage-std"]').textContent();
    if (!missing.includes('Sin datos')) throw Error(`Missing data reported as zero: ${missing}`);
    await page.locator('#starts').selectOption('yes');
    const filtered = await inspect();
    if (filtered.summary === pair.summary) throw Error(`Filter had no effect: ${JSON.stringify({pair, filtered})}`);
    await page.locator('#pair').selectOption('general');
    await page.setViewportSize({ width: 375, height: 800 });
    const mobile = await inspect();
    const mobileShape = await geometry();
    if (!aligned(mobileShape) || mobileShape.violin.lines.length !== 1) throw Error(`Mobile axes or mean lane: ${JSON.stringify(mobileShape)}`);
    if (Math.abs(mobile.card.width - mobile.grid.width) > 1 || mobile.overflow || mobile.parts.some(part => part.chart.right > mobile.card.right + 1)) throw Error(`Mobile width: ${JSON.stringify(mobile)}`);
    await page.locator('#pair option:not([value="general"])').first().evaluate(option => { option.selected = true; option.parentElement.dispatchEvent(new Event('change')); });
    const mobilePair = await geometry();
    if (!aligned(mobilePair) || mobilePair.violin.lines.length !== 2) throw Error(`Mobile pair axes or mean lanes: ${JSON.stringify(mobilePair)}`);
    return { general, pair, filtered, mobile, renderedStyle, layouts };
  } finally { await context.close(); }
};
