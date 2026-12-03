async (page, baseUrl = 'http://127.0.0.1:5175') => {
  await page.goto(new URL('/lab.html', baseUrl).href);
  await page.locator('select[name="mode"]').selectOption('pair');
  await page.locator('select[name="botA"]').selectOption('easy');
  await page.locator('select[name="botB"]').selectOption('easy');
  await page.locator('select[name="size"]').selectOption('9604');
  await page.locator('select[name="workers"]').selectOption('1');
  await page.locator('[data-distribution="turns"] summary').click();
  await page.evaluate(() => {
    const counts = document.querySelector('#counts');
    const pair = document.querySelector('#pair');
    const cancel = document.querySelector('#cancel');
    const selectors = ['[data-chart="turns"]', '[data-chart="trend"]', '[data-distribution="turns"]'];
    let nodes;
    const observer = new MutationObserver(() => {
      if (pair.value === 'general' || cancel.disabled) return;
      const completed = Number(document.querySelector('#count-completed').textContent);
      if (completed === 0 && !nodes) nodes = selectors.map(selector => document.querySelector(selector));
      if (completed < 3 || !document.querySelector('[data-chart="trend"] svg path[d]')) return;
      observer.disconnect();
      window.reportProbe = {
        stable: !!nodes && nodes.every((node, i) => node === document.querySelector(selectors[i])) && nodes[2].open,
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
  const summary = await page.evaluate(() => {
    const completed = Number(document.querySelector('#count-completed').textContent);
    const n = metric => Number(document.querySelector(`[data-summary="${metric}"]`).textContent.match(/n=(\d+)/)?.[1]);
    return {
      duration: n('turns') === completed,
      players: n('health') === completed * 2,
      reset: document.querySelector('#pair').value === 'general' && document.querySelector('#starts').value === '' && document.querySelector('#view-filter').hidden,
      charts: document.querySelectorAll('.metric-card').length === 13 && ['trend', 'turns', 'turns-box', 'turns-histogram'].every(id =>
        document.querySelector(`[data-chart="${id}"] svg path[d]`)?.getAttribute('d')?.length > 0),
    };
  });
  if (!Object.values(summary).every(Boolean)) throw Error(`Unexpected General report: ${JSON.stringify(summary)}`);
  await page.reload();
  await page.waitForFunction(() => document.querySelector('#status').textContent === 'Tanda cancelada. Resultados parciales guardados en este navegador.');
  const restored = await snapshot();
  if (JSON.stringify(restored) !== JSON.stringify(terminal)) throw Error(`Cancellation did not survive reload: ${JSON.stringify({ terminal, restored })}`);
  return { live, terminal, summary, restored };
};
