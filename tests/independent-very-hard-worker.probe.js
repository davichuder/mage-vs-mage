async page => {
  const results = [];
  for (const mode of ['constructor', 'error', 'messageerror', 'invalid', 'timeout', 'duplicate', 'restart', 'exit', 'held']) {
    const context = await page.context().browser().newContext({ reducedMotion: 'reduce' });
    const p = await context.newPage();
    const check = (condition, message) => { if (!condition) throw Error(`${mode}: ${message}`); };
    try {
      await p.clock.install();
      await p.clock.pauseAt(Date.now());
      await p.addInitScript(mode => {
        let seed = 2;
        window.resetRandom = () => seed = 2;
        Math.random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
        window.jobs = [];
        window.Worker = class {
          constructor() {
            if (mode === 'constructor') throw Error('unavailable');
            window.jobs.push(this);
            this.dead = false;
          }
          postMessage(view) { this.input = view; this.data = structuredClone(view); }
          terminate() { this.dead = true; }
        };
      }, mode);
      await p.goto('http://127.0.0.1:5174');
      const setup = async () => {
        await p.locator('[data-start=bot]').click();
        await p.getByLabel('Dificultad').selectOption('very-hard');
        await p.locator('[data-bot-setup] button[type=submit]').click();
      };
      const rolls = async () => {
        for (let step = 0; step < 15 && await p.locator('#decision-dialog').count(); step++) {
          await p.clock.runFor(2000);
          if (await p.locator('[data-roll-next]').count()) await p.locator('[data-roll-next]').click();
          else break;
        }
      };
      await setup();
      await rolls();
      const phase = await p.locator('[aria-current=step]').innerText();
      await p.clock.runFor(100);
      if (mode !== 'constructor') {
        check(await p.evaluate(() => jobs.length === 1), 'one job');
        const data = await p.evaluate(() => jobs[0].data);
        check(Object.keys(data).sort().join(',') === 'actions,hand,owner,pending,phase,players,reacting,units', 'transport whitelist');
        check(data.players.every(player => Object.keys(player).sort().join(',') ===
          'deckCount,delirium,focus,grave,handCount,health,matter,sanity,turns'), 'public player whitelist');
        check(data.hand.every(card => Object.keys(card).sort().join(',') === 'id,uid'), 'own hand whitelist');
      }
      if (['error', 'messageerror', 'invalid'].includes(mode)) {
        await p.evaluate(mode => {
          const job = jobs[0];
          if (mode === 'error') job.onerror({});
          else if (mode === 'messageerror') job.onmessageerror({});
          else job.onmessage({ data: { action: { type: 'recharge', choice: 'bogus' } } });
        }, mode);
      }
      if (mode === 'timeout') {
        await p.clock.runFor(9999);
        check(await p.evaluate(() => !jobs[0].dead), 'no early fallback');
        await p.clock.runFor(1);
      }
      if (['constructor', 'error', 'messageerror', 'invalid', 'timeout'].includes(mode)) {
        check((await p.locator('body').innerText()).includes('se utilizó Difícil para esta jugada.'), 'announced fallback');
        check((await p.locator('[aria-current=step]').innerText()) !== phase, 'legal progress');
        check((await p.locator('.turn-panel').innerText()).includes('Muy difícil'), 'selected level retained');
      }
      if (mode === 'held') {
        for (let step = 0; step < 3; step++) {
          await p.locator('[data-rules]').click();
          check(await p.locator('dialog[open]').count() === 1, 'rules remain responsive');
          await p.keyboard.press('Escape');
          await p.locator('[data-deck]').click();
          check(await p.locator('dialog[open]').count() === 1, 'deck remains responsive');
          await p.keyboard.press('Escape');
        }
        check(await p.evaluate(() => jobs.length === 1 && !jobs[0].dead), 'no duplicate or orphan job');
      }
      if (mode === 'duplicate') {
        await p.evaluate(() => {
          const job = jobs[0], action = { ...job.data.actions[0], privateExtra: 'must not enter engine' };
          job.onmessage({ data: { action } });
          window.before = document.body.innerText;
          job.onmessage({ data: { action } });
          job.onerror({});
        });
        check(await p.evaluate(() => before === document.body.innerText), 'duplicate ignored');
        await p.clock.runFor(1500);
        check(await p.evaluate(() => jobs.length === 2 && !jobs[1].dead), 'new job starts');
        await p.evaluate(() => jobs[0].onmessage({ data: { action: jobs[0].data.actions[0] } }));
        check(await p.evaluate(() => !jobs[1].dead), 'duplicate cannot close newer job');
      }
      if (mode === 'restart' || mode === 'exit') {
        await p.evaluate(() => resetRandom());
        p.once('dialog', dialog => dialog.accept());
        await p.locator(mode === 'exit' ? '[data-exit]' : '[data-restart]').first().click();
        check(await p.evaluate(() => jobs[0].dead), 'old worker terminated');
        if (mode === 'exit') await setup();
        await rolls();
        await p.clock.runFor(100);
        check(await p.evaluate(() => jobs.length === 2 && !jobs[1].dead), 'new worker remains live');
        const before = await p.locator('body').innerText();
        await p.evaluate(() => {
          jobs[0].onmessage({ data: { action: jobs[0].data.actions[0] } });
          jobs[0].onerror({});
          jobs[0].onmessageerror({});
        });
        check(before === await p.locator('body').innerText(), 'stale callbacks preserve new state');
        check(await p.evaluate(() => !jobs[1].dead), 'stale callbacks preserve new worker');
      }
      results.push({ mode, result: 'PASS' });
    } finally { await context.close(); }
  }
  return results;
}
