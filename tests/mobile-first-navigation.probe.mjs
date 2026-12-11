async (browser, baseUrl) => {
  const check = (condition, message) => { if (!condition) throw Error(message); };
  const box = locator => locator.evaluate(el => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return { x: r.x, y: r.y, right: r.right, bottom: r.bottom, width: r.width, height: r.height, hit: !!hit && (hit === el || el.contains(hit)) };
  });
  const usable = async (locator, width, height) => {
    const r = await box(locator);
    check(r.x >= 0 && r.y >= 0 && r.right <= width && r.bottom <= height && r.width >= 44 && r.height >= 44 && r.hit, `not usable: ${JSON.stringify(r)}`);
    return r;
  };
  for (const [width, height] of [[320, 667], [375, 812], [430, 932], [1280, 800]]) {
    const mobile = width < 800;
    const context = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile, reducedMotion: 'reduce' });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    try {
      await page.goto(baseUrl);
      const tap = async locator => mobile ? locator.tap() : locator.click();
      const reference = async () => {
        const dialog = page.locator('#reference-dialog');
        const close = dialog.getByRole('button', { name: 'Cerrar', exact: true });
        check(await close.locator('svg').count() === 1 && (await close.innerText()).trim() === '', `${width}: close is not an icon`);
        if (mobile) {
          const sheet = dialog.locator('.reference-sheet');
          const bounds = await box(sheet), title = await box(dialog.locator('#reference-title')), button = await usable(close, width, height);
          check(bounds.y >= 8 && bounds.bottom <= height - 8, `${width}: reference inset missing: ${JSON.stringify(bounds)}`);
          check(title.right <= button.x && title.y >= bounds.y && title.bottom <= bounds.bottom, `${width}: title obstructed: ${JSON.stringify({ title, button })}`);
          const session = await context.newCDPSession(page);
          const x = Math.round(bounds.x + bounds.width / 2), y = Math.round(bounds.y + bounds.height * .75);
          await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
          for (let step = 1; step <= 5; step++) await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - step * 45 }] });
          await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
          await page.waitForTimeout(1000);
          check(await sheet.evaluate(el => el.scrollTop > 0), `${width}: reference did not scroll by touch`);
          await usable(close, width, height);
          await session.detach();
        }
      };
      if (mobile) {
        const header = await box(page.locator('.topbar'));
        const play = await usable(page.locator('[data-start="bot"]'), width, height);
        check(header.height <= 76 && play.y < 250, `${width}: header or primary choice too low: ${JSON.stringify({ header, play })}`);
        check((await page.locator('.welcome').innerText()).includes('Vida') || (await page.locator('.welcome').innerText()).includes('cuerpo'), `${width}: orientation missing`);
        const menu = page.getByRole('button', { name: 'Menú', exact: true });
        await usable(menu, width, height);
        check(await menu.locator('svg').count() === 1 && (await menu.innerText()).trim() === '', `${width}: menu is not an icon`);
        await tap(menu);
        await page.keyboard.press('Escape');
        check(await page.locator('[data-menu]').getAttribute('aria-expanded') === 'false' && await page.locator('[data-menu]').evaluate(el => el === document.activeElement), `${width}: menu Escape or focus failed`);
        await tap(page.locator('[data-menu]'));
      }
      await tap(page.locator('[data-deck]'));
      const dialog = page.locator('#reference-dialog');
      check(await dialog.isVisible(), `${width}: collection did not open`);
      await reference();
      check(await dialog.locator('[data-catalog-count]').innerText() === '198 diseños', `${width}: count changed`);
      check(await dialog.locator('.deck-filters button[aria-pressed="true"]').count() === 6, `${width}: filter defaults changed`);
      if (mobile) {
        const title = await box(dialog.locator('#reference-title'));
        const close = await usable(dialog.locator('.close-dialog'), width, height);
        check(title.right <= close.x && title.y >= 0 && title.height < 65, `${width}: collection title collides: ${JSON.stringify({ title, close })}`);
        await dialog.locator('.reference-sheet').evaluate(el => { el.scrollTop = 500; });
        await usable(dialog.locator('.close-dialog'), width, height);
      }
      await tap(dialog.locator('[data-kind-filter="creature"]'));
      check(await dialog.locator('[data-catalog-list] article[data-kind="creature"]:not([hidden])').count() === 0, `${width}: filtering changed`);
      await tap(dialog.locator('.close-dialog'));
      await dialog.waitFor({ state: 'detached' });
      check(await page.locator('[data-deck]').evaluate(el => el === document.activeElement), `${width}: collection close lost focus`);
      await tap(page.locator('[data-rules]'));
      check(await page.getByRole('dialog', { name: 'Reglas del duelo' }).isVisible(), `${width}: rules unavailable`);
      await reference();
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'detached' });
      check(await page.locator('[data-rules]').evaluate(el => el === document.activeElement), `${width}: rules Escape lost focus`);
      await tap(page.locator('[data-start="hotseat"]')); 
      await page.locator('#south-name').fill('Sur');
      await page.locator('#north-name').fill('Norte');
      await tap(page.locator('[data-local-setup] [type=submit]'));
      while (await page.locator('#decision-dialog .roll-screen').count()) {
        await page.locator('[data-roll-next]').waitFor({ state: 'visible' });
        await tap(page.locator('[data-roll-next]'));
      }
      check(await page.locator('[data-select-card]').count() === 0, `${width}: hand visible before handoff`);
      if (mobile) await tap(page.locator('[data-menu]'));
      await tap(page.locator('[data-my-deck]'));
      check(await page.getByRole('dialog', { name: 'Mazo inicial' }).isVisible(), `${width}: starter deck unavailable`);
      await reference();
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'detached' });
      check(await page.locator('[data-my-deck]').evaluate(el => el === document.activeElement), `${width}: starter deck Escape lost focus`);
      await tap(page.locator('[data-deck]'));
      await reference();
      await tap(dialog.locator('.close-dialog'));
      await dialog.waitFor({ state: 'detached' });
      check(await page.locator('[data-deck]').evaluate(el => el === document.activeElement), `${width}: duel collection close lost focus`);
      await tap(page.locator('[data-rules]'));
      await reference();
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'detached' });
      check(await page.locator('[data-rules]').evaluate(el => el === document.activeElement), `${width}: duel rules Escape lost focus`);
      const restart = page.locator('.topbar [data-restart]');
      await tap(restart);
      check(await page.getByRole('dialog', { name: '¿Reiniciar la partida?' }).isVisible(), `${width}: restart unavailable`);
      await page.keyboard.press('Escape');
      check(await restart.evaluate(el => el === document.activeElement), `${width}: restart focus not restored`);
      const exit = page.locator('.topbar [data-exit]');
      if (mobile) await usable(exit, width, height);
      await tap(exit);
      const confirm = page.getByRole('dialog', { name: '¿Abandonar la partida?' });
      check(await confirm.isVisible(), `${width}: exit confirmation missing`);
      const stay = confirm.getByRole('button', { name: 'Seguir jugando' });
      const leave = confirm.getByRole('button', { name: 'Abandonar partida' });
      check(await stay.evaluate(el => el === document.activeElement), `${width}: safe default not focused`);
      if (mobile) {
        const a = await usable(stay, width, height), b = await usable(leave, width, height);
        check(Math.abs(a.width - b.width) < 1 && a.width >= width - 80 && a.bottom <= b.y, `${width}: uneven or ungrouped actions: ${JSON.stringify({ a, b })}`);
      }
      await tap(stay);
      await confirm.waitFor({ state: 'detached' });
      check(await exit.evaluate(el => el === document.activeElement), `${width}: cancel did not restore focus`);
      check(await page.locator('[data-ready]').count() === 1 && await page.locator('[data-select-card]').count() === 0, `${width}: cancellation changed handoff privacy`);
      await tap(exit);
      await page.keyboard.press('Escape');
      await confirm.waitFor({ state: 'detached' });
      check(await exit.evaluate(el => el === document.activeElement), `${width}: Escape did not restore focus`);
      await tap(exit);
      await tap(leave);
      await page.locator('[data-start="bot"]').waitFor({ state: 'visible' });
      console.log(`mobile-first-navigation ${width} passed`);
    } finally { await context.close(); }
  }
  for (const scenario of ['menu', 'collection']) {
    const context = await browser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
    const page = await context.newPage();
    page.setDefaultTimeout(6000);
    try {
      await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
      await page.clock.pauseAt(new Date('2026-01-01T00:00:01Z'));
      await page.addInitScript(() => { let seed = 481516; Math.random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296); });
      await page.goto(baseUrl);
      await page.locator('[data-start="bot"]').tap();
      await page.locator('[data-bot-setup] button[type=submit]').tap();
      let observed = false;
      for (let step = 0; step < 100 && !observed; step++) {
        if (await page.locator('#decision-dialog .roll-screen').count()) {
          await page.clock.runFor(2100);
          await page.locator('#decision-dialog [data-roll-next]').tap();
        } else if (await page.locator('#decision-dialog[aria-label="Avance de fase"]').count()) {
          const notice = await page.locator('#decision-dialog[aria-label="Avance de fase"]').elementHandle();
          for (let tick = 0; tick < 70 && await notice.evaluate(el => el.isConnected); tick++) await page.clock.runFor(20);
          check(!await notice.evaluate(el => el.isConnected), `${scenario}: phase notice did not detach in 1400ms`);
        } else if (await page.locator('#decision-dialog').count()) {
          const choices = page.locator('#decision-dialog button[data-action], #decision-dialog button[data-attack-type]');
          check(await choices.count(), `unhandled decision: ${await page.locator('#decision-dialog').innerText()}`);
          await choices.first().tap();
        } else if (await page.locator('.bot-status').count()) {
          const phase = await page.locator('.current-phase').first().innerText().catch(() => 'unavailable');
          if (!phase.includes('Fin de turno')) {
            await page.clock.runFor(100);
            continue;
          }
          if (await page.locator('[data-menu]').getAttribute('aria-expanded') !== 'true') await page.locator('[data-menu]').tap();
          if (scenario === 'menu') await page.locator('[data-deck]').focus();
          else await page.locator('[data-deck]').tap();
          await page.evaluate(() => {
            window.__menuBeforeRedraw = document.querySelector('[data-menu]');
            window.__triggerBeforeRedraw = document.querySelector('[data-deck]');
            window.__referenceBeforeRedraw = document.querySelector('#reference-dialog');
          });
          if (scenario === 'collection') check(await page.evaluate(() => window.__referenceBeforeRedraw?.open && window.__referenceBeforeRedraw.contains(document.activeElement)), 'collection did not open with focus');
          await page.clock.runFor(100);
          const state = await page.evaluate(() => ({
            menuReplaced: !window.__menuBeforeRedraw.isConnected && window.__menuBeforeRedraw !== document.querySelector('[data-menu]'),
            triggerReplaced: !window.__triggerBeforeRedraw.isConnected && window.__triggerBeforeRedraw !== document.querySelector('[data-deck]'),
            sameReferenceOpen: window.__referenceBeforeRedraw?.isConnected && window.__referenceBeforeRedraw.open,
            referenceFocused: window.__referenceBeforeRedraw?.contains(document.activeElement),
            decisionOpen: !!document.querySelector('#decision-dialog[open]')
          }));
          check(state.menuReplaced, `${scenario}: menu did not cross a redraw`);
          if (scenario === 'menu') {
            check(!state.decisionOpen, 'bot redraw opened a decision');
            check(await page.locator('[data-menu]').getAttribute('aria-expanded') === 'true', 'bot redraw closed menu');
            check(await page.locator('[data-deck]').evaluate(el => el === document.activeElement), 'bot redraw lost menu focus');
          } else {
            check(state.triggerReplaced, 'collection trigger did not cross a redraw');
            check(state.sameReferenceOpen, 'reference dialog changed or closed during redraw');
            check(state.referenceFocused, 'focus left reference dialog during redraw');
            await page.keyboard.press('Escape');
            check(await page.locator('[data-deck]').evaluate(el => el === document.activeElement), 'collection close lost trigger focus after redraw');
          }
          observed = true;
        } else if ((await page.locator('.current-phase').count()) && (await page.locator('.current-phase').innerText()).includes('Recarga')) await page.locator('.command-panel [data-action]').nth(2).tap();
        else if ((await page.locator('.current-phase').count()) && (await page.locator('.current-phase').innerText()).includes('Limpieza') && !await page.locator('.phase-end [data-action]').count()) {
          const card = page.locator('.playable-card [data-select-card]').first();
          check(await card.count(), 'cleanup requires discard but no selectable card is visible');
          await card.tap();
          await page.locator('.command-panel').getByRole('button', { name: /Descartar esta carta/ }).tap();
        } else if (await page.locator('.phase-end [data-action]').count()) await page.locator('.phase-end [data-action]').tap();
        else if (await page.locator('.current-phase').count()) throw Error(`stuck in phase: ${await page.locator('.current-phase').innerText()}`);
        else await page.clock.runFor(100);
      }
      const phase = await page.locator('.current-phase').first().innerText().catch(() => 'unavailable');
      check(observed, `${scenario}: bot redraw not reached: phase=${phase}, decision=${await page.locator('#decision-dialog').count()}, bot=${await page.locator('.bot-status').count()}`);
      console.log(`mobile-first-navigation bot redraw ${scenario} passed`);
    } finally { await context.close(); }
  }
}
