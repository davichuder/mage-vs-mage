// Evaluate with a Playwright browser and local Vite base URL.
async (browser, baseUrl) => {
  const failures = [], results = [];
  for (const [width, height] of [[320, 667], [375, 812], [1280, 900]]) {
    const context = await browser.newContext({ viewport: { width, height } });
    const page = await context.newPage();
    const check = (ok, message) => { if (!ok) failures.push(`${width}: ${message}`); };
    try {
      await page.goto(new URL('/lab.html', baseUrl).href);
      await page.locator('#setup [type=submit]:enabled').waitFor();
      check(await page.locator('[name=mode]').inputValue() === 'all', 'default mode changed');
      for (const name of ['botA', 'botB']) check(await page.locator(`[name=${name}]`).isDisabled(), `${name} should be disabled`);
      const geometry = await page.evaluate(() => {
        const labels = [...document.querySelectorAll('#setup > label')];
        const rect = el => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; };
        const size = document.querySelector('[name=size]'), style = getComputedStyle(size);
        const canvas = document.createElement('canvas').getContext('2d'); canvas.font = style.font;
        const available = size.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
        const start = document.querySelector('#setup [type=submit]'), r = start.getBoundingClientRect();
        return { docWidth: document.documentElement.scrollWidth, labels: labels.map(rect), controls: labels.map(l => rect(l.querySelector('select,input'))), start: rect(start), startHit: document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === start, textFits: [...size.options].every(o => canvas.measureText(o.text).width <= available + 1.5) };
      });
      check(geometry.docWidth <= width + 1, 'document overflows');
      check(geometry.textFits, 'attempt option text clipped');
      for (const [i, r] of geometry.controls.entries()) check(r.width >= 44 && (width > 600 || r.height >= 44) && r.x >= 0 && r.right <= width + 1, `control ${i} has insufficient size or overflows`);
      if (width === 375) check(geometry.start.bottom <= height && geometry.startHit, `Start not fully visible and hittable: ${JSON.stringify(geometry.start)}`);
      if (width <= 375) check(Math.abs(geometry.labels[1].y - geometry.labels[2].y) < 2, 'bot fields are not paired');
      else check(Math.abs(geometry.labels[0].y - geometry.labels[1].y) < 2 && Math.abs(geometry.labels[1].y - geometry.labels[2].y) < 2, 'desktop three-column setup changed');
      await page.locator('[name=mode]').selectOption('pair');
      for (const name of ['botA', 'botB']) check(await page.locator(`[name=${name}]`).isEnabled(), `${name} should be enabled in pair mode`);
      await page.locator('#setup [type=submit]').evaluate(el => el.scrollIntoView({ block: 'center' }));
      check(await page.locator('#setup [type=submit]').evaluate(el => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === el; }), 'Start not reachable by scroll');
      results.push(`${width}x${height}: start bottom ${geometry.start.bottom.toFixed(1)}, controls checked`);
    } finally { await context.close(); }
  }
  if (failures.length) throw Error(`${failures.join('\n')}\n${results.join('\n')}`);
  console.log(results.join('\n'));
};
