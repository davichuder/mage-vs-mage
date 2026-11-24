async (page) => {
  const check = (ok, message) => { if (!ok) throw Error(message); };
  const results = [];
  for (const reducedMotion of ['no-preference', 'reduce']) {
    const context = await page.context().browser().newContext({ reducedMotion });
    const p = await context.newPage();
    try {
      await p.clock.install();
      await p.clock.pauseAt(Date.now());
      await p.addInitScript(() => {
        let seed = 481516;
        Math.random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
        window.confirm = () => true;
      });
      await p.goto('http://127.0.0.1:5173');
      await p.locator('[data-start="bot"]').click();
      await p.locator('[data-bot-setup] button[type="submit"]').click();
      const frame = await p.locator('.rolling').first().innerHTML();
      await p.clock.runFor(1999);
      check(await p.locator('[data-roll-next]').count() === 0, 'Early result');
      const same = await p.locator('.rolling').first().innerHTML() === frame;
      check(same === (reducedMotion === 'reduce'), 'Motion policy mismatch');
      await p.clock.runFor(1);
      await p.clock.runFor(30000);
      check(await p.locator('[data-roll-next]').count() === 1, 'Lost acknowledgment');
      check(await p.locator('#decision-dialog [data-restart], #decision-dialog [data-exit]').count() === 0, 'Duplicate modal controls');
      await p.locator('[data-roll-next]').click();
      while (await p.locator('#decision-dialog .roll-screen').count()) {
        await p.clock.runFor(2000);
        await p.locator('[data-roll-next]').click();
      }
      await p.locator('.topbar [data-restart]').click();
      await p.clock.runFor(1999);
      check(await p.locator('[data-roll-next]').count() === 0, 'Restarted roll revealed early');
      await p.clock.runFor(1);
      await p.locator('[data-roll-next]').click();
      while (await p.locator('#decision-dialog .roll-screen').count()) {
        await p.clock.runFor(2000);
        await p.locator('[data-roll-next]').click();
      }
      await p.locator('.topbar [data-exit]').click();
      await p.clock.runFor(30000);
      check(await p.locator('[data-start="bot"]').count() === 1, 'Exit lost');
      check(await p.locator('#decision-dialog').count() === 0, 'Stale modal');
      results.push(`${reducedMotion}: passed`);
    } finally { await context.close(); }
  }
  return results;
}
