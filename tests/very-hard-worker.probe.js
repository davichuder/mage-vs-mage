async page => {
  const check = (value, message) => { if (!value) throw Error(message); };
  for (const difficulty of ['easy', 'medium', 'hard', 'very-hard']) {
    const context = await page.context().browser().newContext({ reducedMotion: 'reduce' });
    const p = await context.newPage();
    try {
      await p.clock.install(); await p.clock.pauseAt(Date.now());
      await p.addInitScript(() => {
        let seed = 2;
        Math.random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
        const NativeWorker = window.Worker;
        window.createdWorkers = 0; window.activeWorkers = 0;
        window.Worker = class extends NativeWorker {
          constructor(...args) { super(...args); window.createdWorkers++; window.activeWorkers++; this.addEventListener('message', () => window.activeWorkers--, { once: true }); }
        };
      });
      await p.goto('http://127.0.0.1:5174');
      await p.locator('[data-start="bot"]').click(); await p.getByLabel('Dificultad').selectOption(difficulty);
      await p.locator('[data-bot-setup] button[type="submit"]').click();
      for (let i = 0; i < 15 && await p.locator('#decision-dialog').count(); i++) {
        await p.clock.runFor(2000);
        if (await p.locator('[data-roll-next]').count()) await p.locator('[data-roll-next]').click(); else break;
      }
      for (let i = 0; i < 100 && !(await p.locator('.turn-panel').innerText()).includes('Turno 2'); i++) {
        await p.clock.runFor(1000);
        const deadline = Date.now() + 15000;
        while (await p.evaluate(() => window.activeWorkers > 0)) {
          if (Date.now() > deadline) throw Error('real worker did not complete');
          await new Promise(resolve => setTimeout(resolve, 25));
        }
        if (await p.locator('[data-roll-next]').count()) await p.locator('[data-roll-next]').click();
      }
      check((await p.locator('.turn-panel').innerText()).includes('Turno 2'), 'legal turn progress');
      check(difficulty === 'very-hard' ? await p.evaluate(() => window.createdWorkers > 0) : await p.evaluate(() => window.createdWorkers === 0), 'worker isolation by difficulty');
    } finally { await context.close(); }
  }
  for (const mode of ['constructor', 'error', 'messageerror', 'invalid', 'timeout', 'duplicate', 'restart', 'exit', 'held']) {
    const context = await page.context().browser().newContext({ reducedMotion: 'reduce' });
    const p = await context.newPage();
    try {
      await p.clock.install(); await p.clock.pauseAt(Date.now());
      await p.addInitScript(mode => {
        let seed = 2;
        window.resetSeed = () => { seed = 2; };
        Math.random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
        window.jobs = [];
        window.Worker = class {
          constructor() { if (mode === 'constructor') throw Error('constructor'); this.terminated = false; window.jobs.push(this); }
          postMessage(value) { this.data = structuredClone(value); }
          terminate() { this.terminated = true; }
        };
      }, mode);
      await p.goto('http://127.0.0.1:5174');
      await p.locator('[data-start="bot"]').click();
      await p.getByLabel('Dificultad').selectOption('very-hard');
      await p.locator('[data-bot-setup] button[type="submit"]').click();
      const finishRolls = async () => {
        for (let i = 0; i < 15 && await p.locator('#decision-dialog').count(); i++) {
          await p.clock.runFor(2000);
          if (await p.locator('[data-roll-next]').count()) await p.locator('[data-roll-next]').click(); else break;
        }
      };
      await finishRolls();
      const before = await p.locator('[aria-current="step"]').innerText();
      await p.clock.runFor(100);
      if (mode !== 'constructor') {
        const info = await p.evaluate(() => ({ count: window.jobs.length, data: window.jobs[0].data }));
        check(info.count === 1, 'exactly one worker');
        check(Object.keys(info.data).every(key => ['actions', 'hand', 'owner', 'pending', 'phase', 'players', 'reacting', 'units'].includes(key)), 'observation whitelist');
        check(info.data.players.every(player => Object.keys(player).every(key => ['health', 'sanity', 'matter', 'focus', 'turns', 'delirium', 'handCount', 'deckCount', 'grave'].includes(key))), 'public player whitelist');
        check(info.data.hand.every(card => Object.keys(card).every(key => ['uid', 'id'].includes(key))), 'own hand card whitelist');
      }
      if (mode === 'held') {
        await p.locator('[data-deck]').click();
        check(await p.getByRole('heading', { name: 'Mazo · catálogo de cartas' }).count() === 1, 'deck responsive');
        await p.keyboard.press('Escape'); await p.locator('[data-rules]').click();
        check(await p.getByRole('heading', { name: 'Reglas del duelo' }).count() === 1, 'rules responsive');
        await p.keyboard.press('Escape');
        check(await p.evaluate(() => window.jobs.filter(job => !job.terminated).length) === 1, 'no orphan workers');
      }
      if (['error', 'messageerror', 'invalid'].includes(mode)) await p.evaluate(mode => {
        const job = window.jobs[0];
        if (mode === 'error') job.onerror({});
        else if (mode === 'messageerror') job.onmessageerror({});
        else job.onmessage({ data: { action: { type: 'impossible' } } });
      }, mode);
      if (mode === 'timeout') await p.clock.runFor(10000);
      if (['constructor', 'error', 'messageerror', 'invalid', 'timeout'].includes(mode)) {
        check((await p.locator('body').innerText()).includes('se utilizó Difícil para esta jugada.'), 'fallback announced');
        check((await p.locator('[aria-current="step"]').innerText()) !== before, 'fallback progresses');
        check((await p.locator('.turn-panel').innerText()).includes('Muy difícil'), 'difficulty retained');
        if (mode !== 'constructor') check(await p.evaluate(() => window.jobs[0].terminated), 'failed worker terminated');
      }
      if (mode === 'duplicate') {
        await p.evaluate(() => {
          const job = window.jobs[0], callback = job.onmessage, action = job.data.actions[0];
          callback({ data: { action } }); window.snapshot = document.body.innerText; callback({ data: { action } });
        });
        check(await p.evaluate(() => window.snapshot === document.body.innerText), 'duplicate callback ignored');
      }
      if (mode === 'restart' || mode === 'exit') {
        await p.evaluate(() => window.resetSeed());
        p.once('dialog', dialog => dialog.accept());
        await p.locator(mode === 'exit' ? '[data-exit]' : '[data-restart]').first().click();
        check(await p.evaluate(() => window.jobs[0].terminated), 'old worker terminated');
        if (mode === 'exit') {
          await p.locator('[data-start="bot"]').click();
          await p.getByLabel('Dificultad').selectOption('very-hard');
          await p.locator('[data-bot-setup] button[type="submit"]').click();
        }
        await finishRolls(); await p.clock.runFor(100);
        check(await p.evaluate(() => window.jobs.length) === 2, 'new worker started');
        const snapshot = await p.locator('body').innerText();
        await p.evaluate(() => { const old = window.jobs[0]; old.onmessage({ data: { action: old.data.actions[0] } }); old.onerror({}); });
        check(await p.locator('body').innerText() === snapshot, 'stale callback ignored');
        check(!await p.evaluate(() => window.jobs[1].terminated), 'stale callback did not terminate new worker');
      }
    } catch (error) { throw Error(`${mode}: ${error.message}`); }
    finally { await context.close(); }
  }
  return 'Very Hard worker lifecycle passed';
}
