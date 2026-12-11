async (browser, baseUrl) => {
  const failures = [];
  for (const scenario of [{ width: 320, height: 667, mode: 'hotseat' }, { width: 320, height: 667, mode: 'bot' }, { width: 375, height: 812, mode: 'bot' }]) {
    const context = await browser.newContext({ viewport: scenario, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    page.setDefaultTimeout(6000);
    try {
      await page.addInitScript(() => { let seed = 481516; Math.random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296); });
      await page.goto(baseUrl);
      await page.locator(`[data-start="${scenario.mode}"]`).tap();
      if (scenario.mode === 'hotseat') {
        await page.locator('#south-name').fill('Álvaro 南');
        await page.locator('#north-name').fill('Zoë 北');
        await page.locator('[data-local-setup] button[type=submit]').tap();
      } else await page.locator('[data-bot-setup] button[type=submit]').tap();
      for (let i = 0; i < 50; i++) {
        if (await page.locator('#decision-dialog .roll-screen').count()) {
          await page.locator('[data-roll-next]').waitFor({ state: 'visible' });
          await page.locator('[data-roll-next]').tap();
        } else if (await page.locator('[data-ready]').count()) {
          if (await page.locator('.hand-panel, [data-mobile-actions]').count()) throw Error('private hand or shortcut exposed during handoff');
          const box = await page.locator('[data-ready]').boundingBox();
          if (!box || box.y < 0 || box.y + box.height > scenario.height) throw Error('handoff CTA outside viewport');
          await page.locator('[data-ready]').tap();
        } else if (await page.locator('.board-cell').count()) break;
        else await page.waitForTimeout(200);
      }
      await page.evaluate(() => window.scrollTo(0, 0));
      const metrics = await page.evaluate(() => {
        const cells = [...document.querySelectorAll('.board-cell')];
        const secondRow = cells[11]?.getBoundingClientRect();
        return { cells: cells.length, secondRowBottom: secondRow?.bottom, cellWidth: secondRow?.width, viewport: innerHeight, boardTop: document.querySelector('.tactical-board')?.getBoundingClientRect().top };
      });
      console.log('mobile-flow ' + JSON.stringify({ ...scenario, ...metrics }));
      if (metrics.cells !== 24 || metrics.secondRowBottom > scenario.height || metrics.cellWidth < 44) throw Error('two complete usable board rows must fit in first screen');
      if (scenario.mode === 'hotseat') {
        const measurements = [];
        const measure = async turn => {
          const bars = await page.locator('.player-bar').evaluateAll(bars => bars.map(bar => ({
            name: bar.querySelector('.player-identity h2')?.textContent,
            vitals: [...bar.querySelectorAll('.vitals label')].map(label => {
              const range = document.createRange();
              const text = [...label.childNodes].find(node => node.nodeType === Node.TEXT_NODE && node.textContent.trim());
              range.selectNodeContents(text);
              const rect = el => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right }; };
              return { label: text.textContent.trim(), text: rect(range), value: rect(label.querySelector('strong')), meter: rect(label.querySelector('progress')) };
            })
          })));
          measurements.push({ turn, bars });
          console.log('mobile-vitals ' + JSON.stringify({ turn, bars }));
        };
        await measure(1);
        for (let step = 0; step < 80; step++) {
          if (await page.locator('[data-ready]').count()) { await page.locator('[data-ready]').tap(); break; }
          if (await page.locator('#decision-dialog .roll-screen').count()) {
            await page.locator('[data-roll-next]').waitFor({ state: 'visible' }); await page.locator('[data-roll-next]').tap();
          } else if (await page.locator('#decision-dialog[aria-label="Avance de fase"]').count()) await page.waitForTimeout(500);
          else if (await page.locator('#decision-dialog').count()) await page.locator('#decision-dialog [data-action]').first().tap();
          else if ((await page.locator('.current-phase').innerText()).includes('Recarga')) await page.locator('.command-panel [data-action]').nth(2).tap();
          else if (await page.locator('.phase-end [data-action]').count()) await page.locator('.phase-end [data-action]').tap();
          else await page.waitForTimeout(500);
        }
        if (!await page.locator('.board-cell').count() || !(await page.locator('.turn-panel').innerText()).includes('Turno 2')) throw Error('second hotseat turn not reached');
        await page.evaluate(() => window.scrollTo(0, 0));
        await measure(2);
        for (const { turn, bars } of measurements) for (const bar of bars) for (const vital of bar.vitals) {
          if (vital.value.bottom > vital.meter.top || vital.text.bottom > vital.meter.top) throw Error(`turn ${turn} ${bar.name} ${vital.label}: value or label overlaps meter: ${JSON.stringify(vital)}`);
        }
      }
      if (scenario.mode === 'bot') {
        const before = await page.evaluate(() => ({ url: location.href, length: history.length }));
        for (let step = 0; step < 80; step++) {
          if (await page.locator('#decision-dialog .roll-screen').count()) {
            await page.locator('[data-roll-next]').waitFor({ state: 'visible' });
            await page.locator('[data-roll-next]').tap();
          } else if (await page.locator('#decision-dialog[aria-label="Avance de fase"], .bot-status').count()) await page.waitForTimeout(500);
          else if (await page.locator('#decision-dialog').count()) await page.locator('#decision-dialog [data-action]').first().tap();
          else if ((await page.locator('.current-phase').innerText()).includes('Recarga')) await page.locator('.command-panel [data-action]').nth(2).tap();
          else if ((await page.locator('.current-phase').innerText()).includes('Despliegue')) break;
          else if (await page.locator('.phase-end [data-action]').count()) await page.locator('.phase-end [data-action]').tap();
          else await page.waitForTimeout(500);
        }
        const card = page.locator('.playable-card [data-select-card][aria-label^="Pacto de Carne,"]').first();
        if (!await card.count()) throw Error('seeded Pacto de Carne not playable');
        await page.evaluate(() => window.scrollTo(0, 0));
        const beforeRoute = await page.locator('.current-phase').textContent();
        await page.getByRole('button', { name: 'Elegir carta', exact: true }).tap();
        if (await page.locator('.current-phase').textContent() !== beforeRoute || await page.locator('.selected-card').count()) throw Error('card route advanced phase or selected a card');
        if (!await page.locator('.hand-panel[data-hand-owner]').evaluate(el => el === document.activeElement)) throw Error('card route did not focus hand');
        if (!await page.locator('.phase-end [data-action]').count()) throw Error('canonical phase skip missing');
        await card.scrollIntoViewIfNeeded();
        const cardVisible = await card.evaluate(el => { const r = el.getBoundingClientRect(); const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return r.top >= 0 && r.bottom <= innerHeight && !!hit && el.contains(hit); });
        if (!cardVisible) throw Error('hand card not visible and hittable before tap');
        await card.tap();
        const target = page.locator('.board-cell.legal-cell').first();
        if (!await target.count()) throw Error('no legal source after selecting Pacto de Carne');
        const details = await target.evaluate(el => { const r = el.getBoundingClientRect(); const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return { top: r.top, bottom: r.bottom, hit: !!hit && el.contains(hit), scrollY }; });
        console.log('mobile-placement ' + JSON.stringify(details));
        if (details.top < 0 || details.bottom > scenario.height || !details.hit) throw Error('legal source is not visible and hittable without caller scroll: ' + JSON.stringify(details));
        const instruction = page.getByText('Elige una casilla libre resaltada de tu Retaguardia como origen del hechizo.').first();
        if (!await instruction.isVisible() || !(await instruction.boundingBox()) || (await instruction.boundingBox()).y < 0 || (await instruction.boundingBox()).y > scenario.height) throw Error('source instruction not visible near board');
        const cancel = page.locator('[data-cancel-selection]').first();
        if (!await cancel.isVisible()) throw Error('explicit cancel missing');
        const skip = page.locator('.phase-end [data-action]');
        if (await skip.count() && await skip.evaluate(el => getComputedStyle(el).backgroundColor === 'rgb(216, 185, 106)')) throw Error('phase skip emphasized during selection');
        const after = await page.evaluate(() => ({ url: location.href, length: history.length }));
        if (JSON.stringify(before) !== JSON.stringify(after)) throw Error('selection changed URL or history');
        const publicState = async () => page.evaluate(() => ({ phase: document.querySelector('.current-phase')?.textContent, players: [...document.querySelectorAll('.player-bar')].map(el => el.innerText), hand: document.querySelector('.hand-panel')?.innerText, log: document.querySelector('.chronicle')?.innerText }));
        const stateBeforeCancel = await publicState();
        const cancelBox = await cancel.boundingBox();
        if (!cancelBox || cancelBox.y < 0 || cancelBox.y + cancelBox.height > scenario.height) throw Error('cancel outside viewport');
        await cancel.tap();
        if (await page.locator('.selected-card, .board-cell.legal-cell, .board-selection').count()) throw Error('cancel left selection markers or guidance');
        if (JSON.stringify(stateBeforeCancel) !== JSON.stringify(await publicState())) throw Error('cancel performed an action or changed phase');
        await card.scrollIntoViewIfNeeded();
        await card.tap();
        if (!await target.count()) throw Error('reselection has no legal source');
        await target.tap();
        if (!await page.locator('#decision-dialog [data-cancel-selection]').isVisible()) throw Error('cost choice lacks cancel');
        const costSkip = page.locator('#decision-dialog .phase-end [data-action]');
        if (await costSkip.count() && await costSkip.evaluate(el => getComputedStyle(el).backgroundColor === 'rgb(216, 185, 106)')) throw Error('phase skip emphasized during cost choice');
        const final = await page.evaluate(() => ({ url: location.href, length: history.length }));
        if (JSON.stringify(before) !== JSON.stringify(final)) throw Error('source choice changed URL or history');
        await page.getByRole('button', { name: 'Entregar Íncubo · +2 Materia' }).tap();
        const owner = await page.locator('.hand-panel[data-hand-owner]').getAttribute('data-hand-owner');
        const ownerName = await page.locator(`.player-bar.owner-${owner} h2`).innerText();
        let placementCell;
        for (let step = 0; step < 120 && placementCell === undefined; step++) {
          if (await page.locator('#decision-dialog .roll-screen').count()) {
            await page.locator('[data-roll-next]').waitFor({ state: 'visible' }); await page.locator('[data-roll-next]').tap();
          } else if (await page.locator('#decision-dialog[aria-label="Avance de fase"], .bot-status').count()) await page.waitForTimeout(500);
          else if (await page.locator('#decision-dialog [data-action]').count()) await page.locator('#decision-dialog [data-action]').first().tap();
          else if ((await page.locator('.current-phase').innerText()).includes('Recarga')) await page.locator('.command-panel [data-action]').nth(2).tap();
          else if ((await page.locator('.current-phase').innerText()).includes('Despliegue') && await page.locator('.playable-card [data-select-card][aria-label^="Saci,"]').count()) {
            await page.locator('.playable-card [data-select-card][aria-label^="Saci,"]').first().tap();
            const placement = page.locator('.board-cell.legal-cell').first();
            placementCell = await placement.getAttribute('data-cell');
            await placement.tap();
          } else if (await page.locator('.phase-end [data-action]').count()) await page.locator('.phase-end [data-action]').tap();
          else await page.waitForTimeout(500);
        }
        if (placementCell === undefined) throw Error('seeded own Saci placement was not reached');
        const piece = page.locator(`.board-cell[data-cell="${placementCell}"]`);
        if (await piece.locator('.unit-name').textContent() !== 'Saci' || !(await piece.getAttribute('aria-label')).includes(`, ${ownerName},`)) throw Error(`placed cell ${placementCell} is not own Saci: ${await piece.getAttribute('aria-label')}`);
        await page.locator('#decision-dialog[aria-label="Avance de fase"]').waitFor({ state: 'detached' });
        await piece.scrollIntoViewIfNeeded();
        const geometry = await piece.evaluate(el => {
          const box = node => { const r = node.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; };
          const rects = Object.fromEntries(['coordinate', 'unit-owner', 'unit-values', 'unit-name'].map(name => [name, box(el.querySelector('.' + name))]));
          const r = el.getBoundingClientRect(), hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
          return { cell: box(el), rects, hit: !!hit && el.contains(hit), label: el.getAttribute('aria-label') };
        });
        console.log('occupied-geometry ' + JSON.stringify({ width: scenario.width, ...geometry }));
        const intersects = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
        if (!geometry.hit || intersects(geometry.rects['unit-name'], geometry.rects['unit-values']) || intersects(geometry.rects.coordinate, geometry.rects['unit-owner'])) throw Error('occupied cell overlap or hit loss: ' + JSON.stringify(geometry));
        await piece.tap();
        const inspector = page.locator('.command-panel .inspector');
        if (!await inspector.locator('h3').filter({ hasText: 'Saci' }).count() || !await inspector.locator('.unit-detail').isVisible()) throw Error('touch did not open Saci inspector');
        await inspector.scrollIntoViewIfNeeded();
        const inspectorDetail = await inspector.locator('.unit-detail').evaluate(el => ({ text: el.innerText, width: el.clientWidth, scrollWidth: el.scrollWidth }));
        if (!inspectorDetail.text.includes('RES restante: 2') || inspectorDetail.scrollWidth > inspectorDetail.width) throw Error('Saci inspector details are not readable: ' + JSON.stringify(inspectorDetail));
        for (let step = 0; step < 120 && !await piece.locator('.unit-availability').count(); step++) {
          if (await piece.locator('.unit-name').textContent() !== 'Saci' || !(await piece.getAttribute('aria-label')).includes(`, ${ownerName},`)) throw Error(`own Saci no longer at placement cell ${placementCell}: ${await piece.getAttribute('aria-label')}`);
          if (await page.locator('#decision-dialog .roll-screen').count()) {
            await page.locator('[data-roll-next]').waitFor({ state: 'visible' }); await page.locator('[data-roll-next]').tap();
          } else if (await page.locator('#decision-dialog[aria-label="Avance de fase"], .bot-status').count()) await page.waitForTimeout(500);
          else if (await page.locator('#decision-dialog [data-action]').count()) await page.locator('#decision-dialog [data-action]').first().tap();
          else if ((await page.locator('.current-phase').innerText()).includes('Recarga')) await page.locator('.command-panel [data-action]').nth(2).tap();
          else if (await page.locator('.phase-end [data-action]').count()) await page.locator('.phase-end [data-action]').tap();
          else await page.waitForTimeout(500);
        }
        if (!await piece.locator('.unit-availability').count()) throw Error(`own Saci at cell ${placementCell} did not reach a Maniobra/Combate availability state`);
        await piece.scrollIntoViewIfNeeded();
        const availability = (await piece.locator('.unit-availability').innerText()).trim();
        const cueGeometry = await piece.evaluate(el => {
          const box = node => { const r = node.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; };
          const r = el.getBoundingClientRect(), hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
          return { rects: Object.fromEntries(['unit-availability', 'unit-values', 'unit-name'].map(name => [name, box(el.querySelector('.' + name))])), hit: !!hit && el.contains(hit), top: r.top, bottom: r.bottom };
        });
        console.log('occupied-availability ' + JSON.stringify({ width: scenario.width, placementCell, ownerName, availability, label: await piece.getAttribute('aria-label'), cueGeometry }));
        const cue = cueGeometry.rects;
        if (!['Puede mover', 'Puede atacar'].includes(availability) || !(await piece.getAttribute('aria-label')).includes(availability) || !cueGeometry.hit || cueGeometry.top < 0 || cueGeometry.bottom > scenario.height || intersects(cue['unit-availability'], cue['unit-values']) || intersects(cue['unit-availability'], cue['unit-name'])) throw Error('own creature ready cue missing, overlapping or not hittable');
        await piece.tap();
        if (!await inspector.locator('h3').filter({ hasText: 'Saci' }).count()) throw Error('ready Saci center touch did not open inspector');
      }
    } catch (error) { failures.push(`${scenario.mode}: ${error.message}`); }
    finally { await context.close(); }
  }
  if (failures.length) throw Error(failures.join('; '));
}
