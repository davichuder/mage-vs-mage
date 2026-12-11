async (browser, baseUrl) => {
  for (const width of [320, 375, 800, 1280]) {
    const context = await browser.newContext({ viewport: { width, height: 800 }, ...(width === 320 ? { isMobile: true, hasTouch: true } : {}) });
    const page = await context.newPage();
    const check = (value, message) => { if (!value) throw new Error(`${width}: ${message}`); };
    try {
      await page.addInitScript(() => {
        let seed = 74;
        Math.random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
      });
      await page.goto(baseUrl);
      if (width === 320) {
        await page.locator('[data-start="bot"]').tap();
        await page.locator('[data-bot-setup] button[type="submit"]').tap();
        const label = (await page.locator('[data-mobile-actions]').textContent()).trim();
        check(label === 'Acciones' || label === 'Elegir recarga', 'non-spectator label changed');
        await page.goto(baseUrl);
      }
      await page.getByRole('button', { name: 'Observar bots', exact: true }).click();
      await page.getByRole('button', { name: 'Observar duelo', exact: true }).click();
      const shortcut = page.locator('[data-mobile-actions]');
      check((await shortcut.textContent()).trim() === 'Controles de reproducción', 'spectator shortcut label is incorrect');
      check(await page.locator('[data-mobile-focus]').count() === 0, 'spectator navigation must not expose a hidden hand');
      if (width === 1280) {
        check(!await shortcut.isVisible(), 'desktop shortcut must remain hidden');
        console.log('spectator shortcut desktop hidden');
        continue;
      } else {
        check(await shortcut.isVisible(), 'mobile shortcut must remain visible');
        if (width === 320) {
          const layout = await shortcut.evaluate(el => {
            const r = el.getBoundingClientRect();
            const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
            return { left: r.left, right: r.right, scrollWidth: el.scrollWidth, clientWidth: el.clientWidth,
              pageWidth: document.documentElement.scrollWidth, viewportWidth: document.documentElement.clientWidth,
              hit: !!hit && (el === hit || el.contains(hit)) };
          });
          check(layout.left >= 0 && layout.right <= layout.viewportWidth && layout.scrollWidth <= layout.clientWidth && layout.pageWidth <= layout.viewportWidth && layout.hit, `shortcut clipped, overflowing or obstructed: ${JSON.stringify(layout)}`);
          await shortcut.tap();
          check(await page.locator('.command-panel').evaluate(panel => panel.contains(document.activeElement)), 'shortcut must focus a control in the spectator panel');
          console.log('spectator shortcut ' + JSON.stringify(layout));
        }
      }
      const summary = page.locator('.turn-details summary');
      const snapshot = () => page.evaluate(() => ({
        count: document.querySelectorAll('.turn-details').length,
        open: document.querySelector('.turn-details')?.open,
        focused: document.activeElement === document.querySelector('.turn-details summary'),
        summary: document.querySelector('.turn-details summary')?.textContent.trim(),
        phase: document.querySelector('.turn-details summary .current-phase')?.textContent.trim(),
        chronicle: document.querySelector('.chronicle ol')?.textContent,
        hand: document.querySelector('.hand-panel')?.textContent.trim(),
        cards: document.querySelectorAll('.hand-panel [data-select-card]').length,
      }));
      const waitChange = async before => {
        await page.waitForFunction(value => document.querySelector('.chronicle ol')?.textContent !== value, before, { timeout: 30000 });
      };
      check(!(await snapshot()).open, 'details should initially be closed');
      await summary.focus();
      await page.keyboard.press('Enter');
      const opened = await snapshot();
      check(opened.open && opened.focused, `keyboard open failed: ${JSON.stringify(opened)}`);
      await waitChange(opened.chronicle);
      const after = await snapshot();
      console.log('spectator-focus open ' + JSON.stringify({ width, opened, after }));
      check(after.count === 1 && after.open && after.focused, 'open details and focused summary must survive a frame');
      check(after.hand === 'Mano oculta' && after.cards === 0, 'spectator hand must remain hidden');
      await page.waitForFunction(value => document.querySelector('.turn-details summary .current-phase')?.textContent.trim() !== value, after.phase, { timeout: 30000 });
      const changed = await snapshot();
      check(changed.summary !== after.summary && changed.phase !== after.phase && /^Turno \d+/.test(changed.summary), 'turn/phase summary must update');
      check(changed.count === 1 && changed.open && changed.focused, 'open focus must persist through phase change');
      await page.keyboard.press('Enter');
      const closed = await snapshot();
      check(!closed.open && closed.focused, 'keyboard close failed');
      await waitChange(closed.chronicle);
      const afterClose = await snapshot();
      check(afterClose.count === 1 && !afterClose.open && afterClose.focused, 'explicitly closed details must remain closed and focused');
      const slider = page.locator('[data-spectator-speed]');
      await slider.focus();
      const beforeOtherFocus = await snapshot();
      await waitChange(beforeOtherFocus.chronicle);
      const final = await snapshot();
      check(await slider.evaluate(el => document.activeElement === el), 'frame stole focus from speed control');
      check(final.count === 1 && !final.open && final.hand === 'Mano oculta' && final.cards === 0, 'closed state, uniqueness and hidden hand must persist');
      console.log('spectator-focus pass ' + JSON.stringify({ width, changed, afterClose, final }));
    } finally {
      await context.close();
    }
  }
}
