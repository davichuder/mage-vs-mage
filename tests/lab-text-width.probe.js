// Run against the real lab in an isolated Playwright browser context.
async (page, baseUrl = 'http://127.0.0.1:5175') => {
  const context = await page.context().browser().newContext();
  const p = await context.newPage();
  const failures = [];
  try {
    for (const width of [1280, 375]) {
      await p.setViewportSize({ width, height: 900 });
      await p.goto(new URL('/lab.html', baseUrl).href);
      await p.locator('#setup [type=submit]:enabled').waitFor();
      await p.locator('#pair').selectOption({ index: 0 });
      await p.locator('details').filter({ has: p.getByText('Cómo interpretar los resultados', { exact: true }) }).locator('summary').click();
      await p.locator('details').filter({ has: p.getByText('Tabla exacta de medidas y rachas', { exact: true }) }).locator('summary').click();

      const errors = await p.evaluate(() => {
        const errors = [];
        const tolerance = 1.5;
        if (document.documentElement.scrollWidth > innerWidth + tolerance) errors.push('document overflows viewport');
        const size = document.querySelector('select[name="size"]');
        const style = getComputedStyle(size);
        const canvas = document.createElement('canvas').getContext('2d');
        canvas.font = style.font;
        const available = size.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
        for (const option of size.options) {
          if (canvas.measureText(option.text).width > available + tolerance)
            errors.push(`selected size text exceeds available width: ${option.text}`);
        }
        const contentBox = el => {
          const rect = el.getBoundingClientRect();
          const style = getComputedStyle(el);
          const left = rect.left + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft);
          const right = rect.right - parseFloat(style.borderRightWidth) - parseFloat(style.paddingRight);
          return { left, right, width: right - left };
        };
        const prose = [
          '.lab > h1 + p', '#worker-plan',
          '.lab > p:not([id])', '[aria-labelledby="results-title"] > p',
          '.lab > details:last-of-type > p',
          '#results [data-score]', '#results .comparison > p:not([data-score])', '#results .metric-card > p', '#exact > p',
          '#failures > p',
        ];
        for (const selector of prose) {
          const nodes = [...document.querySelectorAll(selector)].filter(el => el.getClientRects().length);
          if (!nodes.length) { errors.push(`${selector}: no visible prose`); continue; }
          for (const el of nodes) {
            const box = contentBox(el), parent = contentBox(el.parentElement);
            if (Math.abs(box.left - parent.left) > tolerance || Math.abs(box.right - parent.right) > tolerance)
              errors.push(`${selector}: content ${box.width.toFixed(1)}px does not fill parent ${parent.width.toFixed(1)}px`);
            const range = document.createRange();
            range.selectNodeContents(el);
            const lines = [...range.getClientRects()].filter(rect => rect.width && rect.height);
            if (!lines.length) errors.push(`${selector}: no rendered text`);
            for (let i = 1; i < lines.length; i++) {
              if (lines[i].top + tolerance < lines[i - 1].top)
                errors.push(`${selector}: text flows into another column`);
            }
          }
        }
        const readingGroup = [...document.querySelectorAll('.lab > details:last-of-type > p')];
        for (let i = 1; i < readingGroup.length; i++) {
          if (readingGroup[i].getBoundingClientRect().top + tolerance < readingGroup[i - 1].getBoundingClientRect().bottom)
            errors.push('Interpretation paragraphs are not stacked in reading order');
        }
        const checkGrid = (selector, desktopColumns) => {
          const items = [...document.querySelectorAll(selector)];
          if (items.length < desktopColumns) { errors.push(`${selector}: missing structured items`); return; }
          const first = items[0].getBoundingClientRect(), second = items[1].getBoundingClientRect();
          const sideBySide = Math.abs(first.top - second.top) <= tolerance && second.left >= first.right - tolerance;
          const stacked = second.top >= first.bottom - tolerance;
          if (innerWidth > 600 ? !sideBySide : !stacked)
            errors.push(`${selector}: structured layout changed at ${innerWidth}px`);
        };
        checkGrid('#setup > label', 3);
        checkGrid('.metric-grid > .metric-card', 3);
        checkGrid('.top-cards > div', 2);
        return errors;
      });
      failures.push(...errors.map(error => `${width}px: ${error}`));
    }
    if (failures.length) throw new Error(failures.join('\n'));
  } finally { await context.close(); }
}
