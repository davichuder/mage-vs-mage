// Run against local Vite in an isolated Playwright context.
async (page, base = 'http://127.0.0.1:5175') => {
  const context = await page.context().browser().newContext({ reducedMotion: 'reduce' });
  const p = await context.newPage();
  try {
    let nativePrompts = 0;
    p.on('dialog', prompt => { nativePrompts++; void prompt.dismiss(); });
    await p.goto(`${base}/`);
    await p.locator('[data-start=hotseat]').click();
    await p.locator('#south-name').fill('Alba');
    await p.locator('#north-name').fill('Bruno');
    await p.locator('[data-local-setup] [type=submit]').click();
    for (let i = 0; i < 30; i++) {
      const next = p.locator('[data-roll-next]');
      await next.waitFor();
      const last = await next.textContent() === 'Comenzar turno';
      await next.click();
      if (last) break;
    }
    await p.locator('[data-ready]').click();
    const restart = p.locator('[data-restart]');
    const modal = p.getByRole('dialog', { name: '¿Reiniciar la partida?' });
    const before = await p.locator('main.match').innerHTML();
    await restart.click();
    if (nativePrompts) throw Error('Restart must not use a native prompt');
    await modal.waitFor({ state: 'visible', timeout: 3000 });
    const cancel = modal.getByRole('button', { name: 'Cancelar' });
    if (!await cancel.evaluate(el => el === document.activeElement)) throw Error('Cancel must receive focus first');
    await cancel.click();
    await modal.waitFor({ state: 'hidden' });
    if (await p.locator('main.match').innerHTML() !== before) throw Error('Cancel changed the match');
    if (!await restart.evaluate(el => el === document.activeElement)) throw Error('Cancel must restore focus');
    await p.keyboard.press('Enter');
    await p.keyboard.press('Escape');
    await modal.waitFor({ state: 'hidden' });
    if (await p.locator('main.match').innerHTML() !== before) throw Error('Escape changed the match');
    if (!await restart.evaluate(el => el === document.activeElement)) throw Error('Escape must restore focus');
    await p.keyboard.press('Enter');
    await modal.getByRole('button', { name: 'Reiniciar partida' }).click();
    await p.getByRole('dialog', { name: 'Tirada de dados' }).waitFor();
    for (let i = 0; i < 30; i++) {
      const next = p.locator('[data-roll-next]');
      await next.waitFor();
      const last = await next.textContent() === 'Comenzar turno';
      await next.click();
      if (last) break;
    }
    await p.locator('[data-ready]').click();
    const match = p.locator('main.match');
    if (!await match.getByText('Dos jugadores', { exact: true }).count()) throw Error('Restart changed the mode');
    if (!await match.getByText('Alba', { exact: true }).count() || !await match.getByText('Bruno', { exact: true }).count()) throw Error('Restart lost player names');
    if (!await match.getByText('Turno 1', { exact: true }).count()) throw Error('Restart did not reset the turn');
    if (nativePrompts || await modal.count()) throw Error('Restart showed an extra confirmation');

    for (const closeMethod of ['control', 'cancel', 'enter', 'escape']) {
      const timedContext = await page.context().browser().newContext({ reducedMotion: 'reduce' });
      const timed = await timedContext.newPage();
      await timed.addInitScript(() => {
        let seed = 412;
        Math.random = () => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296);
        window.startedWorkers = 0;
        window.Worker = class { postMessage() { window.startedWorkers++; } terminate() {} };
      });
      const time = new Date('2026-01-01T00:00:00Z');
      await timed.clock.install({ time });
      await timed.clock.pauseAt(new Date(+time + 1000));
      await timed.goto(`${base}/`);
      await timed.locator('[data-start=spectator]').click();
      for (const i of [0, 1]) await timed.locator(`[name=bot-${i}]`).selectOption('very-hard');
      await timed.locator('[data-spectator-setup] [type=submit]').click();
      if (await timed.evaluate(() => window.startedWorkers) !== 0) throw Error('Worker started before pending timer');
      if (closeMethod !== 'control') {
        const state = await timed.locator('main.match').innerHTML();
        const restartButton = timed.locator('[data-restart]');
        await restartButton.click();
        const confirmation = timed.getByRole('dialog', { name: '¿Reiniciar la partida?' });
        await timed.clock.runFor(4000);
        if (await timed.evaluate(() => window.startedWorkers) !== 0 || await timed.locator('main.match').innerHTML() !== state) throw Error('Pending bot advanced while confirmation was open');
        if (closeMethod === 'cancel') await confirmation.getByRole('button', { name: 'Cancelar' }).click();
        else await timed.keyboard.press(closeMethod === 'enter' ? 'Enter' : 'Escape');
        await confirmation.waitFor({ state: 'detached' });
        if (await timed.locator('main.match').innerHTML() !== state) throw Error('Closing confirmation changed pending match');
        if (!await restartButton.evaluate(el => el === document.activeElement)) throw Error('Pending confirmation did not restore focus');
      }
      await timed.clock.runFor(4000);
      if (await timed.evaluate(() => window.startedWorkers) !== 1) throw Error(`Pending bot did not start after ${closeMethod}`);
      await timedContext.close();
    }

    const workerPage = await context.newPage();
    await workerPage.addInitScript(() => {
      window.heldWorkers = [];
      window.Worker = class {
        postMessage() { window.heldWorkers.push(this); }
        terminate() { this.stopped = true; }
      };
    });
    await workerPage.goto(`${base}/`);
    await workerPage.locator('[data-start=spectator]').click();
    for (const i of [0, 1]) await workerPage.locator(`[name=bot-${i}]`).selectOption('very-hard');
    await workerPage.locator('[data-spectator-setup] [type=submit]').click();
    await workerPage.waitForFunction(() => window.heldWorkers.length === 1);
    const workerState = () => workerPage.locator('main.match').innerHTML();
    const replay = i => workerPage.evaluate(i => window.heldWorkers[i].onmessage({ data: {} }), i);
    const original = await workerState();
    await workerPage.locator('[data-restart]').click();
    const workerModal = workerPage.getByRole('dialog', { name: '¿Reiniciar la partida?' });
    if (!await workerPage.evaluate(() => window.heldWorkers[0].stopped)) throw Error('Restart must terminate in-flight worker');
    await replay(0);
    await workerPage.waitForTimeout(1200);
    if (await workerState() !== original) throw Error('Work advanced under restart confirmation');
    await workerModal.getByRole('button', { name: 'Cancelar' }).click();
    await workerPage.waitForFunction(() => window.heldWorkers.length === 2);
    await replay(0);
    if (await workerState() !== original) throw Error('Stale worker advanced after cancellation');
    await replay(1);
    if (await workerState() === original) throw Error('Work did not resume after cancellation');
    await workerPage.waitForFunction(() => window.heldWorkers.length === 3);
    await workerPage.locator('[data-restart]').click();
    await workerModal.getByRole('button', { name: 'Reiniciar partida' }).click();
    await replay(2);
    if (!await workerPage.evaluate(() => window.heldWorkers[2].stopped)) throw Error('Confirmed restart left worker active');

    const finished = await context.newPage();
    await finished.addInitScript(() => {
      let seed = 412;
      Math.random = () => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296);
    });
    await finished.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
    await finished.clock.pauseAt(new Date('2026-01-01T00:00:01Z'));
    await finished.goto(`${base}/`);
    let finishedNative = 0;
    finished.on('dialog', prompt => { finishedNative++; void prompt.dismiss(); });
    await finished.locator('[data-start=spectator]').click();
    for (const i of [0, 1]) await finished.locator(`[name=bot-${i}]`).selectOption('hard');
    await finished.locator('[data-spectator-setup] [type=submit]').click();
    await finished.locator('[data-spectator-speed]').selectOption('50');
    const victory = finished.locator('.victory-panel');
    for (let i = 0; i < 20 && !await victory.count(); i++) await finished.clock.runFor(5000);
    await victory.waitFor({ timeout: 2500 });
    await victory.getByRole('button', { name: 'Nueva partida' }).click();
    if (finishedNative || await finished.getByRole('dialog', { name: '¿Reiniciar la partida?' }).count()) throw Error('Finished restart must be immediate');
    await finished.locator('[data-spectator-speed]').waitFor();
    return { nativePrompts, cancel: true, escape: true, confirmed: true, modeAndNames: true, pendingTimerResume: true, workerPauseAndResume: true, finishedImmediate: true };
  } finally { await context.close(); }
}
