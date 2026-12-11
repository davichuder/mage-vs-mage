async (browser, baseUrl) => {
  const failures = [];
  for (const destination of ['board', 'hand']) {
    const context = await browser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
    const page = await context.newPage();
    page.setDefaultTimeout(6000);
    try {
      await page.clock.install();
      await page.addInitScript(() => { let seed = 481516; Math.random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296); });
      await page.goto(baseUrl);
      await page.locator('[data-start="bot"]').tap();
      await page.locator('[data-bot-setup] button[type=submit]').tap();
      const selector = destination === 'board' ? '.tactical-board' : '.hand-panel[data-hand-owner]';
      let observed = false;
      for (let step = 0; step < 100 && !observed; step++) {
        if (await page.locator('#decision-dialog .roll-screen').count()) {
          await page.clock.fastForward(2100);
          await page.locator('#decision-dialog [data-roll-next]').tap();
        } else if (await page.locator('#decision-dialog').count()) {
          await page.clock.fastForward(1500);
          if (await page.locator('#decision-dialog [data-action]').count()) await page.locator('#decision-dialog [data-action]').first().tap();
        } else if (await page.locator('.bot-status').count()) {
          await page.locator(`[data-mobile-focus="${destination}"]`).tap();
          if (!await page.locator(selector).evaluate(el => el === document.activeElement)) throw Error('route did not focus target');
          const before = await page.evaluate(selector => {
            window.__focusBefore = document.querySelector(selector);
            return { x: scrollX, y: scrollY };
          }, selector);
          await page.clock.fastForward(100);
          if (await page.locator('dialog[open]').count()) continue;
          const after = await page.evaluate(selector => ({ detached: !window.__focusBefore.isConnected, replaced: window.__focusBefore !== document.querySelector(selector), focused: document.querySelector(selector) === document.activeElement, x: scrollX, y: scrollY }), selector);
          if (!after.detached || !after.replaced) throw Error('target did not redraw');
          if (!after.focused) throw Error('focus lost across a redraw without a dialog');
          if (after.x !== before.x || after.y !== before.y) throw Error(`passive redraw scrolled: ${JSON.stringify({ before, after })}`);
          observed = true;
        } else if ((await page.locator('.current-phase').count()) && (await page.locator('.current-phase').innerText()).includes('Recarga')) await page.locator('.command-panel [data-action]').nth(2).tap();
        else if (await page.locator('.phase-end [data-action]').count()) await page.locator('.phase-end [data-action]').tap();
        else await page.clock.fastForward(1500);
      }
      if (!observed) throw Error('stable bot redraw not reached');
      console.log(`mobile-duel-redraw-focus ${destination} passed`);
    } catch (error) { failures.push(`${destination}: ${error.message}`); }
    finally { await context.close(); }
  }
  if (failures.length) throw Error(failures.join('; '));
}
