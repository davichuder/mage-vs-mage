// Run against local Vite in a Playwright host; supply page and base URL.
async (page, base = 'http://127.0.0.1:5175') => {
  const failures = [];
  for (const viewport of [{ width: 665, height: 895 }, { width: 390, height: 844 }, { width: 1280, height: 720 }]) {
    const context = await page.context().browser().newContext({ viewport, reducedMotion: 'reduce' });
    try {
      await context.route('**/*', route => route.request().url().startsWith(`${base}/`) ? route.continue() : route.abort());
      const p = await context.newPage();
      await p.addInitScript(() => {
        let seed = 412;
        Math.random = () => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296);
      });
      await p.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
      await p.clock.pauseAt(new Date('2026-01-01T00:00:01Z'));
      await p.goto(`${base}/`);
      await p.locator('[data-start=spectator]').click();
      for (const i of [0, 1]) await p.locator(`[name=bot-${i}]`).selectOption('hard');
      await p.locator('[data-spectator-setup] [type=submit]').click();
      await p.locator('[data-spectator-speed]').selectOption('50');
      const victory = p.locator('.victory-panel');
      for (let i = 0; i < 10 && !await victory.count(); i++) await p.clock.runFor(5000);
      await victory.waitFor({ timeout: 2500 });
      if (await victory.locator('.victory-stat-card').count() !== 3) throw Error('Expected three statistic cards');

      // Keep the seeded hard-bot match and its statistics; lengthen only the displayed
      // difficulty labels afterward to exercise the real "Muy difícil" name layout.
      const replaced = await victory.evaluate(element => {
        const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        let count = 0;
        while (walker.nextNode()) {
          const node = walker.currentNode;
          if (node.textContent.includes('Difícil')) {
            node.textContent = node.textContent.replaceAll('Difícil', 'Muy difícil');
            count++;
          }
        }
        return count;
      });
      if (replaced < 3) throw Error(`Expected visible hard-bot names, found ${replaced} text nodes`);

      const metrics = await victory.evaluate(panel => {
        const sheet = panel.parentElement;
        const rect = element => {
          const { top, bottom, left, right, width, height } = element.getBoundingClientRect();
          return { top, bottom, left, right, width, height };
        };
        const cards = [...panel.querySelectorAll('.victory-stat-card')];
        const label = [...cards[0].querySelectorAll('dt')].find(dt => dt.textContent.trim() === 'Comenzó');
        const labelRects = [];
        if (label && label.firstChild && label.firstChild.nodeType === Node.TEXT_NODE) {
          const range = document.createRange();
          for (let i = 0; i < label.firstChild.textContent.length; i++) {
            range.setStart(label.firstChild, i);
            range.setEnd(label.firstChild, i + 1);
            labelRects.push(rect(range));
          }
        }
        const actions = [...panel.querySelectorAll('button')].filter(button => ['Nueva partida', 'Salir'].includes(button.textContent.trim()));
        return {
          clientWidth: sheet.clientWidth, scrollWidth: sheet.scrollWidth,
          clientHeight: sheet.clientHeight, scrollHeight: sheet.scrollHeight,
          sheet: rect(sheet), cards: cards.map(rect), labelRects,
          titleFontSize: panel.querySelector('h2') ? parseFloat(getComputedStyle(panel.querySelector('h2')).fontSize) : null,
          actions: actions.map(button => ({ name: button.textContent.trim(), ...rect(button) })),
        };
      });
      const problems = [];
      const tolerance = 1;
      if (metrics.scrollWidth > metrics.clientWidth + tolerance) problems.push('horizontal overflow');
      if (metrics.scrollHeight > metrics.clientHeight + tolerance) problems.push('vertical overflow');
      if (!(metrics.titleFontSize >= 40)) problems.push('winner heading is smaller than 40px');
      if (metrics.labelRects.length !== 'Comenzó'.length || metrics.labelRects.some(r => Math.abs(r.top - metrics.labelRects[0].top) > tolerance)) problems.push('Comenzó is missing or wraps');
      if (viewport.width >= 665 && Math.abs(metrics.cards[1].top - metrics.cards[2].top) > tolerance) problems.push('player cards are not aligned');
      if (metrics.actions.length !== 2) problems.push('missing actions');
      for (const action of metrics.actions) {
        if (action.width <= 0 || action.height <= 0 || action.top < Math.max(0, metrics.sheet.top) - tolerance || action.bottom > Math.min(viewport.height, metrics.sheet.bottom) + tolerance || action.left < Math.max(0, metrics.sheet.left) - tolerance || action.right > Math.min(viewport.width, metrics.sheet.right) + tolerance) problems.push(`${action.name} is outside visible dialog bounds`);
      }
      if (problems.length) failures.push(`${viewport.width}x${viewport.height}: ${problems.join(', ')}; metrics=${JSON.stringify(metrics)}`);
      await victory.getByRole('button', { name: 'Nueva partida' }).scrollIntoViewIfNeeded();
      await victory.getByRole('button', { name: 'Salir', exact: true }).click();
      await p.locator('[data-start=spectator]').waitFor({ timeout: 2500 });
    } finally {
      await context.close();
    }
  }
  if (failures.length) throw Error(failures.join('\n'));
}
