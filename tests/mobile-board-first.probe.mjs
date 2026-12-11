async (browser, baseUrl) => {
  for (const [width, height] of [[320, 667], [375, 812]]) {
    const context = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    page.setDefaultTimeout(6000);
    try {
      await page.addInitScript(() => { let seed = 481516; Math.random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296); });
      await page.goto(baseUrl);
      await page.locator('[data-start="bot"]').tap();
      await page.locator('[data-bot-setup] button[type="submit"]').tap();
      for (let step = 0; step < 80; step++) {
        if (await page.locator('#decision-dialog .roll-screen').count()) {
          await page.locator('#decision-dialog [data-roll-next]').waitFor({ state: 'visible' });
          await page.locator('#decision-dialog [data-roll-next]').tap();
        } else if (await page.locator('#decision-dialog[aria-label="Avance de fase"], .bot-status').count()) await page.waitForTimeout(500);
        else if (await page.locator('#decision-dialog').count()) await page.locator('#decision-dialog [data-action]').first().tap();
        else if ((await page.locator('.current-phase').innerText()).includes('Recarga')) break;
        else await page.waitForTimeout(500);
      }
      await page.evaluate(() => window.scrollTo(0, 0));
      const result = await page.evaluate(() => {
        const cells = [...document.querySelectorAll('.board-cell')];
        const visible = el => { const r = el.getBoundingClientRect(), hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return r.top >= 0 && r.bottom <= innerHeight && r.width >= 44 && r.height >= 44 && (hit === el || el.contains(hit)); };
        const board = document.querySelector('.tactical-board').getBoundingClientRect();
        const bars = [...document.querySelectorAll('.player-bar')];
        return { count: cells.length, usable: cells.every(visible), board: { top: board.top, bottom: board.bottom }, vitals: bars.map(bar => [...bar.querySelectorAll('.vitals label')].map(el => { const r = el.getBoundingClientRect(); return { text: el.innerText.trim(), top: r.top, bottom: r.bottom, visible: !!el.innerText.trim() && r.top >= 0 && r.bottom <= innerHeight };  })), order: bars[0].compareDocumentPosition(document.querySelector('.tactical-board')) & Node.DOCUMENT_POSITION_FOLLOWING && document.querySelector('.tactical-board').compareDocumentPosition(bars[1]) & Node.DOCUMENT_POSITION_FOLLOWING };
      });
      if (result.count !== 24 || !result.usable || !result.order || result.vitals.length !== 2 || result.vitals.some(row => row.length !== 2 || row.some(value => !value.visible))) throw Error(`${width} initial arena: ${JSON.stringify(result)}`);
      console.log(`baseline arena ${width}: ${JSON.stringify(result)}`);
      if (result.board.top >= height / 2) throw Error(`${width}: board starts below upper half: ${JSON.stringify(result.board)}`);
      await page.getByRole('button', { name: 'Mano', exact: true }).tap();
      if (!await page.locator('.hand-panel[data-hand-owner]').evaluate(el => el === document.activeElement)) throw Error('hand route did not focus hand');
      const phaseVisible = await page.locator('.mobile-toolbar-phase').evaluate(el => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && el.textContent === document.querySelector('.current-phase').textContent; });
      if (!phaseVisible) throw Error(`${width}: current phase not visible at hand`);
      await page.getByRole('button', { name: 'Elegir recarga', exact: true }).tap();
      if (!await page.locator('.command-panel [data-action]').nth(2).evaluate(el => el === document.activeElement)) throw Error('recharge route did not focus action');
      console.log(`board-first ${width}: ${JSON.stringify(result)}`);
    } finally { await context.close(); }
  }
}
