async (browser, baseUrl) => {
  const context = await browser.newContext({ viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  const actions = [];
  const nativeDialogs = [];
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.stack || error.message));
  let actionCount = 0;
  let sawTurnNineSaci = false;
  let step = 'setup';
  const deadline = Date.now() + 170000;
  const check = (condition, message) => { if (!condition) throw Error(message); };
  const publicProgress = async () => JSON.stringify(await page.evaluate(() => ({
    phase: document.querySelector('.current-phase')?.textContent?.trim(),
    turn: document.querySelector('.turn-panel')?.innerText,
    decision: document.querySelector('#decision-dialog')?.innerText,
    bot: document.querySelector('.bot-status')?.innerText
  })));
  const tap = async (locator, purpose, expectProgress = false) => {
    check(Date.now() < deadline, 'time budget exceeded');
    check(actionCount < 800, 'player action limit exceeded');
    const button = locator.first();
    const label = ((await button.getAttribute('aria-label')) || (await button.innerText())).trim().replace(/\s+/g, ' ').slice(0, 120);
    const before = expectProgress ? await publicProgress() : null;
    await button.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await button.tap({ timeout: 4000 });
    actionCount++;
    actions.push(`${purpose}: ${label}`);
    if (actions.length > 30) actions.shift();
    check(pageErrors.length === 0, `uncaught page errors: ${JSON.stringify(pageErrors)}`);
    if (expectProgress) check(await publicProgress() !== before, `${purpose}: tap did not advance public phase, decision, or turn`);
  };
  page.setDefaultTimeout(4000);
  page.on('dialog', async dialog => { nativeDialogs.push(dialog.message()); await dialog.dismiss(); });
  try {
    await page.addInitScript(() => {
      let seed = 481516;
      Math.random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
    });
    await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
    await page.clock.pauseAt(new Date('2026-01-01T00:00:01Z'));
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded', timeout: 10000 });
    const viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight, scale: visualViewport?.scale }));
    check(viewport.width === 360 && viewport.height === 800 && Math.abs(viewport.scale - 1) < 0.01, `unexpected viewport: ${JSON.stringify(viewport)}`);
    await tap(page.locator('[data-start="bot"]'), 'start bot');
    check(await page.locator('#bot-difficulty').inputValue() === 'easy', 'default bot is not beginner/easy');
    await tap(page.locator('[data-bot-setup] button[type="submit"]'), 'begin duel');

    const victory = page.locator('#decision-dialog .victory-panel');
    for (let iteration = 0; iteration < 1200; iteration++) {
      check(Date.now() < deadline, 'time budget exceeded');
      if (await victory.isVisible()) break;
      if (await page.locator('#decision-dialog .roll-screen').count()) {
        step = 'roll';
        await page.clock.runFor(2000);
        await tap(page.locator('#decision-dialog [data-roll-next]'), 'acknowledge roll');
        continue;
      }
      if (await page.locator('#decision-dialog[aria-label="Avance de fase"]').count()) {
        step = 'phase notice';
        await page.clock.runFor(1500);
        continue;
      }
      const decision = page.locator('#decision-dialog');
      if (await decision.count()) {
        step = 'decision: ' + (await decision.innerText()).replace(/\s+/g, ' ').slice(0, 200);
        const choices = decision.locator('button[data-action], button[data-attack-type]');
        check(await choices.count(), 'unhandled mandatory decision');
        await tap(choices.first(), 'resolve decision');
        continue;
      }
      if (await page.locator('.bot-status').count()) {
        step = 'bot';
        await page.clock.runFor(1500);
        continue;
      }
      if (!await page.locator('.current-phase').count()) {
        step = 'waiting for phase';
        await page.clock.runFor(1500);
        continue;
      }
      const phase = (await page.locator('.current-phase').innerText()).replace(/^\d+\.\s*/, '').trim();
      step = 'phase: ' + phase;
      if (phase === 'Desguazar' && /^Turno 9 ·/.test(await page.locator('.turn-details summary span').innerText())) {
        const saci = page.locator('.command-panel').getByRole('button', { name: 'Desguazar Saci', exact: true });
        await saci.first().waitFor({ state: 'visible', timeout: 4000 });
        check(await saci.count() === 1, 'turn 9 must expose exactly one Desguazar Saci control');
        check(await saci.isEnabled(), 'turn 9 Desguazar Saci is disabled');
        await saci.scrollIntoViewIfNeeded();
        await saci.tap({ trial: true, timeout: 4000 });
        sawTurnNineSaci = true;
      }
      if (phase === 'Recarga') {
        await tap(page.locator('.command-panel').getByRole('button', { name: /\+1 Materia y \+1 Foco/ }), 'balanced recharge', true);
      } else if (phase === 'Limpieza' && !await page.locator('.phase-end [data-action]').count()) {
        const card = page.locator('.playable-card [data-select-card]').first();
        check(await card.count(), 'cleanup requires discard but no selectable card is visible');
        await tap(card, 'select discard');
        await tap(page.locator('.command-panel').getByRole('button', { name: /Descartar esta carta/ }), 'discard');
      } else {
        const end = page.locator('.phase-end [data-action]');
        if (await end.count()) await tap(end, 'pass ' + phase, true);
        else await page.clock.runFor(1500);
      }
    }
    check(sawTurnNineSaci, 'turn 9 Desguazar Saci state was not seen');
    check(await victory.isVisible(), 'bounded traversal did not reach a terminal result');
    step = 'terminal result';
    const outcome = (await victory.locator('h2').innerText()).trim();
    check(/ gana$/.test(outcome), `missing winner: ${outcome}`);
    const stats = victory.locator('.victory-stats');
    await stats.scrollIntoViewIfNeeded();
    check(await stats.isVisible() && await stats.getByText('Turnos', { exact: true }).isVisible() && await stats.getByText('Vida', { exact: true }).count() === 2, 'terminal statistics are not visible');
    const promptsBeforeExit = nativeDialogs.length;
    await tap(victory.getByRole('button', { name: 'Salir', exact: true }), 'exit result');
    await page.locator('[data-start="bot"]').waitFor({ state: 'visible', timeout: 4000 });
    check(nativeDialogs.length === promptsBeforeExit && !await page.locator('#exit-title').count(), 'terminal exit unexpectedly requested confirmation');
    check(!await victory.count(), 'terminal result remained after exit');
    check(pageErrors.length === 0, `uncaught page errors: ${JSON.stringify(pageErrors)}`);
    const result = { viewport, outcome, actionCount, sawTurnNineSaci, recentActions: actions, pageErrors, returnedToStart: true };
    console.log('touch-duel-result ' + JSON.stringify(result));
    return result;
  } catch (error) {
    const phase = await page.locator('.current-phase').first().innerText().catch(() => 'unavailable');
    const latestLog = await page.locator('.chronicle li').first().innerText().catch(() => 'unavailable');
    throw Error(JSON.stringify({ error: error.message, step, phase, latestLog, actionCount, recentActions: actions, pageErrors }));
  } finally {
    await context.close();
  }
}
