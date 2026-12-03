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
          const game = createGame('bot', seededRng(job.seed), job.bots);
          const stats = createMatchStats(game);
          // Pair: easy wins the first three games. Mirror: starter wins once,
          // responder wins once. The last record is always an excluded failure.
          game.winner = kind === 'pair' ? job.bots.indexOf('easy') : job.index === 0 ? stats.first : 1 - stats.first;
          game.phase = 'finished';
          stats.cardActions[job.bots.indexOf('easy')].plays = { C01: 2, C02: 1 };
          const snapshot = matchSnapshot(game, stats);
          await writeLab(db, { record: { ...job, status: job.index === count - 1 ? 'failed' : 'completed', snapshot } });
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
  try {
    await p.goto(new URL('/lab.html', baseUrl).href);
    await p.locator('#setup [type=submit]:enabled').waitFor();
    await restore('pair');
    const pair = await scope();
    check(pair.options.length === 2 && pair.options.filter(option => option.value === 'general').length === 1 && pair.options.some(option => option.value !== 'general' && /fácil/i.test(option.text) && /medio/i.test(option.text)), `Pair options: ${JSON.stringify(pair)}`);
    check(pair.buttons.length === 2 && ['easy:medium', 'medium:easy'].every(key => pair.buttons.some(button => `${button.a}:${button.b}` === key)), `Pair matrix: ${JSON.stringify(pair)}`);
    check(pair.buttons.find(button => button.a === 'easy').text.includes('(2/2)') && pair.buttons.find(button => button.a === 'medium').text.includes('(0/1)'), `Pair matrix denominators: ${JSON.stringify(pair)}`);
    await p.locator('#matrix button[data-a="easy"][data-b="medium"]').click();
    await scores({ starter: { easy: '2/2', medium: '0/1' }, responder: { easy: '1/1', medium: '0/2' } });
    check(await p.locator('[data-top="0"] .top-card-bar').count() >= 2, 'Existing card ranking disappeared');
    await p.locator('#starts').selectOption('yes');
    check((await p.locator('[data-score]').innerText()).includes('2/2') && (await p.locator('[data-score]').innerText()).includes('0/2'), 'Starter filter did not retain its pair scores');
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
    await restore('all');
    const all = await scope();
    check(all.options.length === 16 && all.options.filter(option => option.value === 'general').length === 1 && all.buttons.length === 25 && new Set(all.buttons.map(button => `${button.a}:${button.b}`)).size === 25, `All scope: ${JSON.stringify(all)}`);
    return { pair, mirror, all };
  } finally { await context.close(); }
};
