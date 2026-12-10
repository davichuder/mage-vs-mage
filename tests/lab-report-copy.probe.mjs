// Callable by the existing Playwright probe host against the local Vite server.
async (page, baseUrl = 'http://127.0.0.1:5175') => {
  const context = await page.context().browser().newContext({ viewport: page.viewportSize() });
  const p = await context.newPage();
  const check = (ok, message) => { if (!ok) throw Error(message); };
  try {
    await p.goto(new URL('/lab.html', baseUrl).href);
    await p.locator('#setup [type=submit]:enabled').waitFor();
    const verify = async (general, populated) => {
      const copy = await p.evaluate(() => ({
        help: document.querySelector('.lab > details:last-of-type').textContent,
        confidence: document.querySelector('[aria-labelledby="progress-title"] + p').textContent,
        matrixNotes: [...document.querySelectorAll('[aria-labelledby="results-title"] > p')].map(note => note.textContent),
        destroyed: [...document.querySelectorAll('.metric-card')].find(card => card.querySelector('h4').textContent === 'Criaturas propias destruidas').textContent,
        score: document.querySelector('[data-score]').textContent,
        incomplete: document.querySelector('#failures').parentElement.textContent,
        page: document.querySelector('main').textContent,
        cards: [...document.querySelectorAll('.metric-card')].map(card => {
          const box = card.querySelector('[data-chart$="-box"]');
          const violin = card.querySelector('[data-chart]:not([data-chart$="-box"]):not([data-chart$="-histogram"])');
          return { id: box?.dataset.chart, boxKey: box?.previousElementSibling.textContent, violinKey: violin?.previousElementSibling.textContent, charts: [...card.querySelectorAll('[data-chart]')].map(host => host.dataset.chart), categorical: card.classList.contains('reason-card'), text: card.textContent };
        }),
        sharedKey: [...document.querySelectorAll('.comparison > p')].some(p => /◆ media|línea: mediana/.test(p.textContent)),
        roles: document.querySelector('.comparison')?.textContent || '',
        exact: document.querySelector('#exact').textContent,
        summaries: [...document.querySelectorAll('[data-summary]')].map(node => node.textContent),
        telemetry: [...document.querySelectorAll('[data-telemetry]')].map(node => node.textContent),
      }));
      check(copy.confidence === 'El margen de error del selector es orientativo, con un nivel de confianza del 95 %.' && (copy.page.match(/95\s*%/g) || []).length === 1, 'Selector confidence note must be concise and the only 95% note');
      check(copy.matrixNotes.length === 1 && copy.matrixNotes[0] === 'El bot de la fila comienza y el de la columna responde. Cada celda muestra la proporción de victorias de quien comienza y su intervalo de Wilson, calculados con las mismas partidas completadas, incluso en enfrentamientos espejo. Este intervalo no sirve para estimar la diferencia entre celdas que comparten semillas.' && (copy.matrixNotes[0].match(/partidas completadas/g) || []).length === 1 && !copy.matrixNotes[0].includes('95 %'), 'Matrix must have one coherent note with a shared completed-games sample and no repeated confidence');
      check(copy.incomplete.includes('Una partida fallida consume un intento; no se repite.') && (copy.page.match(/Una partida fallida consume un intento; no se repite\./g) || []).length === 1, 'Failed-attempt rule must appear once in incomplete games');
      check(!copy.destroyed.includes('criaturas propias que salieron del tablero') && !copy.help.includes('criaturas propias que salieron del tablero'), 'Destroyed-creature explanation must not repeat the title');
      check(copy.incomplete.includes('Las partidas fallidas, limitadas y canceladas no son victorias ni derrotas.') && (copy.page.match(/no son victorias ni derrotas/g) || []).length === 1 && !copy.page.includes('no cuenta como victoria ni derrota'), 'Incomplete-outcome rule must appear once in its section');
      check(copy.score.includes('Una muestra pequeña no basta para concluir que hay una diferencia de habilidad.') && copy.score.includes('Los resultados con semillas emparejadas están correlacionados y no prueban diferencias pequeñas.') && !copy.help.includes('semillas emparejadas'), 'Both distinct sampling caveats must appear in the report');
      const numeric = copy.cards.filter(card => card.id);
      const expected = ['turns', 'summoned', 'destroyed', 'health', 'sanity', 'spells', 'equipment', 'scraps', 'discards', 'firstDamage', 'presence'];
      check(copy.cards.length === 12 && JSON.stringify(numeric.map(card => card.id)) === JSON.stringify(expected.map(id => `${id}-box`)) && numeric.every((card, i) => JSON.stringify(card.charts) === JSON.stringify([expected[i], `${expected[i]}-box`, `${expected[i]}-histogram`])), 'Report must contain exactly 11 numeric chart sets in 12 cards');
      check(copy.cards.filter(card => !card.id).length === 1 && copy.cards.find(card => !card.id).categorical && copy.cards.find(card => !card.id).charts.length === 0 && !/◆ media|línea: mediana/.test(copy.cards.find(card => !card.id).text), 'Categorical card must have no numeric chart or legend');
      check(numeric.every(card => card.violinKey === 'Distribución' && card.boxKey === 'Diagrama de caja') && !copy.sharedKey, 'Plots must have concise names without duplicate legend keys');
      check(copy.help.includes('desviación estándar es poblacional') && copy.help.includes('iniciativa se decide con dados'), 'Shared interpretation context disappeared');
      if (!general) {
        check((copy.roles.match(/Victorias \/ partidas completadas/g) || []).length === 1, 'Role denominator explanation must appear once');
        check(copy.exact.includes('orden programado') && copy.exact.includes('se interrumpen ante una partida incompleta') && copy.exact.includes('n cuenta rachas observadas') && !copy.help.includes('orden programado'), 'Streak explanation must be next to exact streaks only');
      }
      check(copy.summaries.length === 9 && copy.summaries.every(s => s.includes(populated ? 'n=' : 'n=0')) && copy.telemetry.length === 2 && copy.telemetry.every(s => s.includes('Sin datos') && s.includes('cobertura')), 'Metric summaries or telemetry coverage missing');
      return copy;
    };
    await verify(true, false);
    await p.locator('#pair').selectOption({ index: 1 });
    await verify(false, false);
    await p.evaluate(async () => {
      const { withLabDatabase, writeLab, labRevision } = await import('/src/game/lab-storage.ts');
      const { planBatch, seededRng } = await import('/src/game/simulation.ts');
      const { createGame } = await import('/src/game/engine.ts');
      const { createMatchStats, matchSnapshot } = await import('/src/game/statistics.ts');
      const config = { gamesPerPair: 30, seed: 42, bots: ['easy', 'medium'] };
      const jobs = planBatch(config);
      const batch = { id: 'copy-probe', revision: labRevision, config, total: jobs.length, state: 'cancelled' };
      await withLabDatabase(async db => {
        await writeLab(db, { replace: true, batch });
        for (const job of jobs.slice(0, 2)) {
          const game = createGame('bot', seededRng(job.seed), job.bots);
          const stats = createMatchStats(game);
          game.winner = 0; game.phase = 'finished';
          await writeLab(db, { record: { ...job, status: 'completed', snapshot: matchSnapshot(game, stats) } });
        }
      });
    });
    await p.reload();
    await p.getByText('Tanda cancelada. Resultados parciales guardados en este navegador.', { exact: true }).waitFor();
    await p.locator('#pair').selectOption('general');
    const general = await verify(true, true);
    check(general.score.includes('2 partidas completadas · 4 observaciones de jugador'), `General numbers changed: ${general.score}`);
    await p.locator('#matrix button[data-a="easy"][data-b="medium"]').click();
    const pair = await verify(false, true);
    check((pair.score.match(/1\/2/g) || []).length === 2, `Matchup numbers changed: ${pair.score}`);
    await p.locator('#starts').selectOption('yes');
    check((await p.locator('[data-score]').innerText()).includes('/'), 'Starter filter stopped updating score');
    await p.locator('#pair').selectOption('general');
    check(await p.locator('#view-filter').isHidden() && await p.locator('#starts').inputValue() === '', 'General filter reset changed');
    return { empty: 'General and matchup', populated: '2 games, 4 observations, matchup and filter' };
  } finally { await context.close(); }
};
