async (page, baseUrl = 'http://127.0.0.1:5175') => {
  await page.goto(new URL('/lab.html', baseUrl).href);
  await page.locator('select[name="mode"]').selectOption('pair');
  await page.locator('select[name="botA"]').selectOption('easy');
  await page.locator('select[name="botB"]').selectOption('easy');
  await page.locator('[data-distribution="turns"] summary').click();
  await page.evaluate(() => {
    const counts = document.querySelector('#counts');
    const pair = document.querySelector('#pair');
    const cancel = document.querySelector('#cancel');
    const selectors = ['[data-chart="turns"]', '[data-chart="trend"]', '[data-distribution="turns"]'];
    let nodes;
    const observer = new MutationObserver(() => {
      if (pair.value === 'general' || cancel.disabled) return;
      const completed = Number(counts.textContent.match(/Completadas: (\d+)/)?.[1]);
      if (completed === 0) nodes = selectors.map(selector => document.querySelector(selector));
      if (completed < 3 || !document.querySelector('[data-chart="trend"] svg path[d]')) return;
      observer.disconnect();
      window.reportProbe = {
        stable: !!nodes && nodes.every((node, i) => node === document.querySelector(selectors[i])) && nodes[2].open,
        partial: Number(counts.textContent.match(/Procesadas: (\d+)/)?.[1]) < Number(counts.textContent.match(/Configuradas: (\d+)/)?.[1]),
      };
      if (window.reportProbe.partial) cancel.click();
    });
    observer.observe(counts, { childList: true });
  });
  await page.getByRole('button', { name: 'Iniciar simulación' }).click();
  await page.waitForFunction(() => window.reportProbe);
  const live = await page.evaluate(() => window.reportProbe);
  if (!live.stable || !live.partial) throw Error(`Report changed during streaming: ${JSON.stringify(live)}`);
  await page.waitForFunction(() => !document.querySelector('#setup button[type="submit"]').disabled);
  await page.locator('#starts').selectOption('yes');
  await page.locator('#pair').selectOption('general');
  const summary = await page.evaluate(() => {
    const counts = document.querySelector('#counts').textContent;
    const completed = Number(counts.match(/Completadas: (\d+)/)?.[1]);
    const n = metric => Number(document.querySelector(`[data-summary="${metric}"]`).textContent.match(/n=(\d+)/)?.[1]);
    return {
      cancelled: /Canceladas: [1-9]/.test(counts),
      duration: n('turns') === completed,
      players: n('health') === completed * 2,
      reset: document.querySelector('#starts').value === '' && document.querySelector('#view-filter').hidden,
      charts: document.querySelectorAll('.metric-card').length === 13 && ['trend', 'turns', 'turns-box', 'turns-histogram'].every(id =>
        document.querySelector(`[data-chart="${id}"] svg path[d]`)?.getAttribute('d')?.length > 0),
    };
  });
  if (!Object.values(summary).every(Boolean)) throw Error(`Unexpected General report: ${JSON.stringify(summary)}`);
  return { live, summary };
};
