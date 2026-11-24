async page => {
  const check = (condition, message) => { if (!condition) throw Error(message); };
  for (const width of [375, 768, 1024, 1440]) {
    for (const [difficulty, label, description] of [
      ['easy', 'Fácil', 'Elige al azar entre las opciones legales, sin estrategia.'],
      ['medium', 'Medio', 'Favorece jugadas útiles con azar ponderado, usando su mano y la información pública.'],
      ['hard', 'Difícil', 'Planifica jugadas cortas y respuestas públicas, con azar entre las mejores opciones y sin información oculta.'],
      ['very-hard', 'Muy difícil', 'Planifica secuencias y respuestas públicas con límites de búsqueda, sin información oculta.'],
    ]) {
    const context = await page.context().browser().newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
    const p = await context.newPage();
    try {
      await p.clock.install();
      await p.clock.pauseAt(Date.now());
      await p.addInitScript(() => {
        let seed = 2;
        Math.random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
        const NativeWorker = window.Worker;
        window.activeWorkers = 0;
        window.createdWorkers = 0;
        window.Worker = class extends NativeWorker {
          constructor(...args) { super(...args); window.activeWorkers++; window.createdWorkers++; this.addEventListener('message', () => window.activeWorkers--, { once: true }); }
        };
      });
      await p.goto('http://127.0.0.1:5174');
      await p.locator('[data-start="bot"]').click();
      const select = p.getByLabel('Dificultad');
      check(await select.count() === 1 && await p.locator('#decision-dialog').count() === 0, 'setup must precede dice');
      check(await select.locator('option:not(:disabled)').count() === 4 && await select.inputValue() === 'easy', 'all four levels must be enabled with Easy selected initially');
      for (const id of ['easy', 'medium', 'hard', 'very-hard']) check(await select.locator(`option[value="${id}"]`).count() === 1, `${id} must appear exactly once`);
      await select.focus();
      check(await select.evaluate(el => document.activeElement === el), 'native select must support keyboard focus');
      check(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `horizontal overflow at ${width}`);
      // Synthetic public-form tampering: disable a supported option and submit it.
      await select.evaluate(el => { const option = el.querySelector('option[value="medium"]'); el.value = 'medium'; option.disabled = true; el.form.requestSubmit(); option.disabled = false; });
      check(await p.locator('[data-bot-setup]').count() === 1 && await p.locator('#decision-dialog').count() === 0, 'disabled difficulty started game');
      // Synthetic public-form tampering: add an unknown option and submit it.
      await select.evaluate(el => { el.add(new Option('Unknown', 'unknown')); el.value = 'unknown'; el.form.requestSubmit(); });
      check(await p.locator('[data-bot-setup]').count() === 1 && await p.locator('#decision-dialog').count() === 0, 'unknown difficulty started game');
      await select.selectOption(difficulty);
      check(await p.locator('#bot-description').innerText() === description, 'selected description must match');
      await p.locator('[data-setup-back]').click();
      await p.locator('[data-start="bot"]').click();
      check(await select.inputValue() === difficulty && await p.locator('#bot-description').innerText() === description, 'setup must retain selection and description');
      await p.locator('[data-bot-setup] button[type="submit"]').click();
      check(await p.locator('#decision-dialog').count() === 1, 'valid selection must start dice');
      for (let i = 0; i < 15 && await p.locator('#decision-dialog').count(); i++) {
        await p.clock.runFor(2000);
        const next = p.locator('[data-roll-next]');
        if (await next.count()) await next.click();
        else break;
      }
      check((await p.locator('body').innerText()).includes(`Bot · ${label}`), 'chosen level must be visible');
      check((await p.locator('.turn-panel').innerText()).includes(`Turno de Bot · ${label}`), 'seed must start the bot turn');
      const status = await p.locator('.bot-status').innerText();
      check(status.includes(description) && status.includes('No tiene acceso a la información privada de tu mano ni de tu mazo.'), 'bot status must describe the selected difficulty and privacy');
      for (let i = 0; i < 100 && !(await p.locator('.turn-panel').innerText()).includes('Turno 2'); i++) {
        await p.clock.runFor(difficulty === 'very-hard' ? 1000 : 2000);
        if (difficulty === 'very-hard' && await p.evaluate(() => window.activeWorkers > 0)) {
          const deadline = Date.now() + 15000;
          while (await p.evaluate(() => window.activeWorkers > 0)) {
            if (Date.now() > deadline) throw Error('real worker did not complete');
            await new Promise(resolve => setTimeout(resolve, 25));
          }
        }
        if (await p.locator('[data-roll-next]').count()) await p.locator('[data-roll-next]').click();
      }
      const turn = await p.locator('.turn-panel').innerText();
      check(turn.includes('Turno 2') && !turn.includes(`Turno de Bot · ${label}`), 'bot must finish its turn and hand over to the human');
      check(difficulty === 'very-hard' ? await p.evaluate(() => window.createdWorkers > 0) : await p.evaluate(() => window.createdWorkers === 0), 'only Very Hard creates workers');
      p.once('dialog', dialog => dialog.accept());
      await p.locator('[data-restart]').first().click();
      check((await p.locator('body').innerText()).includes(`Bot · ${label}`), 'restart must retain level');
      for (let i = 0; i < 15 && await p.locator('[data-roll-next], .rolling').count(); i++) {
        await p.clock.runFor(2000);
        if (await p.locator('[data-roll-next]').count()) await p.locator('[data-roll-next]').click();
      }
      p.once('dialog', dialog => dialog.accept());
      await p.locator('[data-exit]').first().click();
      check(await p.locator('[data-start="bot"]').count() === 1, 'exit must return home');
      await p.locator('[data-start="bot"]').click();
      await p.locator('[data-setup-back]').click();
      check(await p.locator('[data-start="bot"]').count() === 1, 'setup back must return home');
      await p.locator('[data-start="bot"]').click();
      await p.locator('[data-home]').click();
      check(await p.locator('[data-start="hotseat"]').count() === 1, 'home must clear setup');
      await p.locator('[data-start="hotseat"]').click();
      check(await p.locator('#south-name:required').count() === 1 && await p.locator('#north-name:required').count() === 1, 'hotseat names must remain required');
      await p.locator('#south-name').fill('Sur');
      await p.locator('#north-name').fill('Norte');
      await p.locator('[data-local-setup] button[type="submit"]').click();
      check(await p.locator('#decision-dialog').count() === 1, 'hotseat must start normally');
    } catch (error) { throw Error(`${width}px ${difficulty}: ${error.message}`); }
    finally { await context.close(); }
    }
  }
  return 'bot difficulty setup passed';
}
