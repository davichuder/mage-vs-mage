// Run in an isolated Playwright browser context against the local Vite server.
async (page, baseUrl = 'http://127.0.0.1:5175') => {
  const context = await page.context().browser().newContext({ viewport: { width: 375, height: 800 } });
  const p = await context.newPage();
  const check = (ok, message) => { if (!ok) throw Error(message); };
  const snapshot = () => p.evaluate(() => {
    const value = id => document.querySelector(id).textContent.trim();
    const progress = document.querySelector('#progress');
    const section = document.querySelector('[aria-labelledby="progress-title"]');
    return {
      counts: ['processed', 'completed', 'failed', 'total', 'limited', 'cancelled'].map(id => Number(value(`#count-${id}`))),
      percent: value('#progress-percent'), value: progress.value, max: progress.max,
      details: ['seed', 'matchups', 'size', 'workers'].map(id => value(`#batch-${id}`)),
      fits: section.scrollWidth <= section.clientWidth && [...section.querySelectorAll('.progress-card')].every(card => card.scrollWidth <= card.clientWidth),
    };
  });
  try {
    await p.goto(new URL('/lab.html', baseUrl).href);
    await p.locator('#setup [type=submit]:enabled').waitFor();
    const empty = await snapshot();
    check(empty.counts.every(n => n === 0) && empty.percent === '0 %' && empty.details.every(v => v === '—') && empty.fits, `Empty: ${JSON.stringify(empty)}`);
    await p.evaluate(async () => {
      const { withLabDatabase, writeLab, labRevision } = await import('/src/game/lab-storage.ts');
      const { planBatch } = await import('/src/game/simulation.ts');
      const config = { gamesPerPair: 30, seed: 0, bots: ['easy', 'easy'] };
      await withLabDatabase(db => writeLab(db, { replace: true, batch: { id: 'progress-probe', revision: labRevision, config, total: 30, state: 'pending' }, record: { ...planBatch(config)[0], status: 'failed' } }));
    });
    await p.reload();
    await p.locator('#resume:visible').waitFor();
    const pending = await snapshot();
    check(pending.counts.join(',') === '1,0,1,30,0,0' && pending.value === 1 && pending.max === 30 && pending.percent === '3,33 %' && pending.details[0] === '0' && pending.details[2] === '30' && pending.details[3] === '—' && pending.fits, `Pending: ${JSON.stringify(pending)}`);
    await p.locator('select[name="workers"]').selectOption('1');
    await p.locator('#resume').click();
    await p.locator('#resume-dialog').getByRole('button', { name: 'Continuar' }).click();
    await p.locator('#status').filter({ hasText: 'Simulación en curso' }).waitFor();
    const active = await snapshot();
    check(active.details[3] === '1' && active.value >= 1 && active.value < 30 && active.fits, `Active: ${JSON.stringify(active)}`);
    await p.locator('#status').filter({ hasText: 'Tanda finalizada' }).waitFor({ timeout: 120000 });
    for (const width of [375, 1280]) {
      await p.setViewportSize({ width, height: 800 });
      const finished = await snapshot();
      const [processed, completed, failed, total, limited, cancelled] = finished.counts;
      check(processed === 30 && total === 30 && completed + failed + limited + cancelled === processed && failed >= 1 && finished.value === 30 && finished.max === 30 && finished.percent === '100 %' && finished.details[3] === '—' && finished.fits, `Finished ${width}: ${JSON.stringify(finished)}`);
    }
    return { empty, pending, active };
  } finally { await context.close(); }
};
