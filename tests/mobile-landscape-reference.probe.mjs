async (browser, baseUrl) => {
  const check = (condition, message) => { if (!condition) throw Error(message); };
  for (const [width, height, touch] of [[667, 375, true], [812, 375, true], [932, 430, true], [932, 430, false]]) {
    const context = await browser.newContext({ viewport: { width, height }, isMobile: touch, hasTouch: touch, reducedMotion: 'reduce' });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    try {
      await page.addInitScript(() => { let seed = 481516; Math.random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296); });
      await page.goto(baseUrl);
      const menu = page.getByRole('button', { name: 'Menú', exact: true });
      check(await menu.isVisible() === touch, `${width}: menu visibility incorrect for touch=${touch}`);
      const activate = async locator => touch ? locator.tap() : locator.click();
      if (touch) {
        check(await menu.locator('svg').count() === 1 && (await menu.innerText()).trim() === '', `${width}: menu icon missing`);
        await activate(menu);
      }
      const reference = async (trigger, name, escape) => {
        await activate(trigger);
        const dialog = page.getByRole('dialog', { name, exact: true });
        check(await dialog.isVisible(), `${width}: ${name} unavailable`);
        const close = dialog.getByRole('button', { name: 'Cerrar', exact: true });
        check(await close.isVisible() && await close.locator('svg').count() === 1 && (await close.innerText()).trim() === '', `${width}: close icon missing`);
        check(await dialog.evaluate(el => el.contains(document.activeElement)), `${width}: dialog focus missing`);
        const geometry = await dialog.evaluate(el => {
          const sheet = el.querySelector('.reference-sheet').getBoundingClientRect();
          const title = el.querySelector('#reference-title').getBoundingClientRect();
          const close = el.querySelector('.close-dialog').getBoundingClientRect();
          const hit = document.elementFromPoint(close.x + close.width / 2, close.y + close.height / 2);
          return { top: sheet.top, bottom: sheet.bottom, titleTop: title.top, titleBottom: title.bottom, titleRight: title.right, closeLeft: close.left, closeTop: close.top, closeBottom: close.bottom, closeWidth: close.width, closeHeight: close.height, hit: !!hit && (hit === el.querySelector('.close-dialog') || el.querySelector('.close-dialog').contains(hit)) };
        });
        if (touch) check(geometry.top >= 8 && geometry.bottom <= height - 8 && geometry.titleTop >= geometry.top && geometry.titleBottom <= geometry.bottom && geometry.titleRight <= geometry.closeLeft && geometry.closeTop >= 0 && geometry.closeBottom <= height && geometry.closeWidth >= 44 && geometry.closeHeight >= 44 && geometry.hit, `${width}: reference framing: ${JSON.stringify(geometry)}`);
        else check(geometry.top < 8 && geometry.bottom > height - 8, `${width}: desktop reference framing changed: ${JSON.stringify(geometry)}`);
        if (escape) await page.keyboard.press('Escape'); else await activate(close);
        await dialog.waitFor({ state: 'detached' });
        check(await trigger.evaluate(el => el === document.activeElement), `${width}: ${name} close focus lost`);
      };
      await reference(page.locator('[data-deck]'), 'Colección completa', false);
      await reference(page.locator('[data-rules]'), 'Reglas del duelo', true);
      await activate(page.locator('[data-start="hotseat"]'));
      await page.locator('#south-name').fill('Sur');
      await page.locator('#north-name').fill('Norte');
      await activate(page.locator('[data-local-setup] [type=submit]'));
      while (await page.locator('#decision-dialog .roll-screen').count()) {
        await page.locator('[data-roll-next]').waitFor({ state: 'visible' });
        await activate(page.locator('[data-roll-next]'));
      }
      if (touch) await activate(page.locator('[data-menu]'));
      await reference(page.locator('[data-my-deck]'), 'Mazo inicial', false);
      console.log(`mobile-landscape-reference ${width}x${height} touch=${touch} passed`);
    } finally { await context.close(); }
  }
}
