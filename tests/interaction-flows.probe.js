async (page) => {
  const check = (condition, message) => { if (!condition) throw Error(message); };
  const findings = [];
  await page.addInitScript(() => {
    let seed = 481516;
    Math.random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
    window.confirm = () => true;
  });
  try { await page.clock.install(); } catch { /* The host may already have installed it. */ }
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('http://127.0.0.1:5173');
  await page.locator('[data-start="hotseat"]').click();
  await page.locator('#south-name').fill('Ada');
  await page.locator('#north-name').fill('Lin');
  await page.locator('[data-local-setup] button[type="submit"]').click();
  await page.keyboard.press('Escape');
  check(await page.locator('#decision-dialog[open]').count() === 1, 'S12: Escape closed mandatory roll');
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press('Tab');
    check(await page.locator('#decision-dialog').evaluate(el => el.contains(document.activeElement) || document.activeElement === document.body), 'S12: Tab focused a background control');
  }
  await page.clock.fastForward(2000);
  await page.clock.fastForward(5000);
  check(await page.locator('#decision-dialog [data-roll-next]').count() === 1, 'S8: result did not persist for five seconds');
  for (let ties = 0; await page.locator('#decision-dialog').count(); ties++) {
    check(ties < 10, 'initiative tie limit');
    await page.locator('[data-roll-next]').click();
    if (await page.locator('#decision-dialog').count()) await page.clock.fastForward(2000);
  }
  findings.push('S8/S12: mandatory dice survive Escape, block background Tab, and persist five seconds');
  const seen = new Set();
  for (let step = 0; step < 30 && seen.size < 2; step++) {
    if (await page.locator('#decision-dialog[aria-label="Avance de fase"]').count()) {
      await page.clock.fastForward(1400);
      continue;
    }
    if (await page.locator('[data-ready]').count()) {
      check(await page.locator('[data-select-card]').count() === 0, 'S3: private cards visible at handoff');
      await page.locator('[data-ready]').click();
    }
    if (await page.locator('.board-frame').count()) {
      const state = await page.evaluate(() => {
        const frame = document.querySelector('.board-frame');
        const hand = document.querySelector('.hand-panel');
        return { perspective: frame.dataset.perspective, first: frame.querySelector('[data-cell]').dataset.cell,
          handBelow: !!(frame.compareDocumentPosition(hand) & Node.DOCUMENT_POSITION_FOLLOWING) };
      });
      check(state.first === (state.perspective === '0' ? '18' : '5') && state.handBelow, `S3: ${JSON.stringify(state)}`);
      seen.add(state.perspective);
    }
    const phase = (await page.locator('.current-phase').innerText()).replace(/^\d+\.\s*/, '');
    if (phase === 'Recarga') await page.locator('.command-panel [data-action]').first().click();
    else {
      const end = page.locator('.phase-end [data-action]');
      if (await end.count()) await end.click();
      else await page.clock.fastForward(1500);
    }
  }
  check(seen.size === 2, `S3: both perspectives not reached: ${[...seen]}`);
  findings.push('S3: both logical orientations, hand below, handoff hidden');
  await page.locator('[data-deck]').click();
  check(await page.locator('#reference-dialog [data-board-example]').count() === 0 && await page.locator('#reference-dialog .inspector-heading .unit-token').count() > 0, 'S19: catalogue must use board token as primary icon');
  check(await page.locator('#reference-dialog .inspector-stats svg').count() > 0, 'S19: missing stat icons');
  await page.locator('#reference-dialog [aria-label="Cerrar"]').click();
  findings.push('S19: catalogue contains board tokens and stat icons without duplicate example');
  await page.locator('[data-restart]').first().click();
  check(await page.locator('#decision-dialog [data-restart], #decision-dialog [data-exit]').count() === 0, 'dice: duplicate modal controls');
  await page.clock.fastForward(1000);
  check(await page.locator('#decision-dialog [data-roll-next]').count() === 0, 'S11: restarted roll revealed early');
  await page.clock.fastForward(1000);
  check(await page.locator('#decision-dialog [data-roll-next]').count() === 1, 'S11: restarted roll did not reveal');
  while (await page.locator('#decision-dialog .roll-screen').count()) {
    if (!await page.locator('[data-roll-next]').count()) await page.clock.fastForward(2000);
    await page.locator('[data-roll-next]').click();
  }
  await page.locator('.topbar [data-restart]').click();
  while (await page.locator('#decision-dialog .roll-screen').count()) {
    await page.clock.fastForward(2000);
    await page.locator('[data-roll-next]').click();
  }
  await page.locator('.topbar [data-exit]').click();
  await page.clock.fastForward(5000);
  check(await page.locator('[data-start="bot"]').count() === 1 && await page.locator('#decision-dialog').count() === 0, 'S11: stale timer after exit');
  findings.push('S11: restarted roll and exit after acknowledgment leave no stale roll');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.locator('[data-start="bot"]').click();
  await page.locator('[data-bot-setup] button[type="submit"]').click();
  const reduced = await page.locator('.rolling').first().innerHTML();
  await page.clock.fastForward(1900);
  check(await page.locator('.rolling').first().innerHTML() === reduced && await page.locator('[data-roll-next]').count() === 0, 'S11: reduced-motion roll changed or revealed early');
  await page.clock.fastForward(100);
  check(await page.locator('[data-roll-next]').count() === 1, 'S11: reduced-motion roll did not reveal');
  findings.push('S11: reduced-motion dice stay static until the two-second acknowledgment');
  while (await page.locator('#decision-dialog .roll-screen').count()) {
    if (!await page.locator('[data-roll-next]').count()) await page.clock.fastForward(2000);
    await page.locator('[data-roll-next]').click();
  }
  await page.locator('.topbar [data-exit]').click();
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.locator('[data-start="hotseat"]').click();
  await page.locator('#south-name').fill('Ada');
  await page.locator('#north-name').fill('Lin');
  await page.locator('[data-local-setup] button[type="submit"]').click();
  const observed = new Set();
  let cardCursor = 0;
  for (let step = 0; step < 600; step++) {
    if (await page.locator('#decision-dialog .victory-panel').count()) {
      const size = await page.locator('.victory-panel h2').evaluate(el => parseFloat(getComputedStyle(el).fontSize));
      check(size >= 40, `S20: winner heading too small (${size}px)`);
      observed.add('winner: ' + await page.locator('.victory-panel h2').innerText());
      break;
    }
    if (await page.locator('#decision-dialog .roll-screen').count()) {
      await page.clock.fastForward(2000);
      await page.locator('#decision-dialog [data-roll-next]').click();
      continue;
    }
    if (await page.locator('#decision-dialog').count()) {
      if (await page.locator('#decision-dialog[aria-label="Avance de fase"]').count()) {
        await page.clock.fastForward(1400);
        continue;
      }
      observed.add('foreground: ' + (await page.locator('#decision-dialog h2').first().allInnerTexts()).join('') || 'choice');
      const choice = page.locator('#decision-dialog [data-action], #decision-dialog [data-attack-type]').first();
      if (await choice.count()) await choice.click();
      else await page.locator('#decision-dialog [data-cancel-selection]').click();
      continue;
    }
    if (await page.locator('[data-ready]').count()) {
      check(await page.locator('[data-select-card]').count() === 0, 'S3: handoff leaked cards');
      observed.add('handoff');
      await page.locator('[data-ready]').click();
      continue;
    }
    const phase = (await page.locator('.current-phase').innerText()).replace(/^\d+\.\s*/, '');
    if (phase === 'Recarga') { await page.locator('.command-panel [data-action]').nth(2).click(); continue; }
    if (phase === 'Limpieza') {
      if (await page.locator('.phase-end [data-action]').count()) {
        await page.locator('.phase-end [data-action]').click();
        continue;
      }
      await page.locator('.playable-card [data-select-card]').first().click();
      await page.locator('.command-panel .action-list [data-action]').first().click();
      continue;
    }
    if (phase === 'Desguazar' || phase === 'Despliegue') {
      const groups = page.locator('.hand-group');
      if (await groups.count() === 2) {
        const coordinates = await groups.evaluateAll(els => els.map(el => el.getBoundingClientRect().top));
        check(coordinates[0] < coordinates[1], 'S4: hand groups not in separate rows');
        observed.add('separate hand rows');
      }
      const scrap = page.locator('.scrap-options [data-action]');
      if (await scrap.count()) {
        const owner = await page.locator('[data-hand-owner]').getAttribute('data-hand-owner');
        const readZones = async () => {
          const result = [];
          for (const [kind, heading] of [['grave', 'Cementerio'], ['exile', 'Exilio']]) {
            await page.locator(`[data-zone="${owner}"][data-zone-kind="${kind}"]`).click();
            check((await page.locator('#reference-title').innerText()).startsWith(heading), 'S22/S23: wrong zone title');
            result.push({ heading, count: await page.locator('#reference-dialog .zone-count .badge').evaluateAll(items => items.reduce((total, badge) => total + Number(badge.textContent.replace('×', '')), 0)), cards: await page.locator('#reference-dialog .zone-card').count() });
            await page.locator('#reference-dialog [aria-label="Cerrar"]').click();
          }
          return result;
        };
        const before = await readZones();
        check(before[0].heading === 'Cementerio' && before[1].heading === 'Exilio' && before[0].count > 0 && before[0].cards > 0, 'S22/S23: missing populated cemetery');
        await scrap.first().click();
        check(await page.locator('.scrap-options').count() === 0, 'S14: Scrap remained after use');
        const after = await readZones();
        check(after[0].count === before[0].count - 1 && after[1].count === before[1].count + 1 && after[1].cards > 0, 'S22/S23: zone counts did not follow Scrap');
        observed.add('legal Scrap once; populated separate zones count grave -1 exile +1');
        continue;
      }
      if (phase === 'Desguazar') {
        if (await page.locator('.phase-end [data-action]').count()) await page.locator('.phase-end [data-action]').click();
        else await page.clock.fastForward(1500);
        continue;
      }
      const cards = page.locator('.playable-card [data-select-card]');
      if (await cards.count() && cardCursor++ % 3 !== 2) {
        const selected = cards.nth(cardCursor % await cards.count());
        const id = await selected.locator('..').locator('[data-info-card]').getAttribute('data-info-card');
        await selected.click();
        const targets = page.locator('.board-cell.legal-cell');
        if (await targets.count()) {
          await targets.first().click();
          if (['C04', 'M03'].includes(id)) {
            check(await page.locator('#decision-dialog .roll-screen').count() === 0, `${id}: die-free spell rolled`);
            check(await page.locator(`.selected-card [data-info-card="${id}"]`).count() === 0, `${id}: source did not resolve`);
            observed.add(id + ' resolves without die');
          }
          if (id === 'M04' && await page.locator('#decision-dialog').count()) observed.add('M04 foreground grave choice');
          if (id === 'H03' && await page.locator('.board-cell.legal-cell').count()) {
            await page.locator('.board-cell.legal-cell').first().click();
            check(await page.locator('#decision-dialog .roll-screen').count() === 0, 'H03: die-free spell rolled');
            observed.add('H03 target resolves without die');
          }
          continue;
        }
        const actions = page.locator('.command-panel .action-list [data-action]');
        if (await actions.count()) { await actions.first().click(); continue; }
      }
    }
    if (phase === 'Maniobra' || phase === 'Combate') {
      check(await page.locator('.scrap-options').count() === 0, 'S14: Scrap appeared after deployment');
      const ready = page.locator('.ready-unit');
      if (await ready.count()) {
        check(await ready.first().locator('.unit-availability svg').count() === 1, `${phase}: missing availability icon`);
        observed.add(phase + ' ready icon');
        await ready.first().click();
        if (await page.locator('[data-mage-target] [data-action]').count()) {
          observed.add('mage edge');
          await page.locator('[data-mage-target] [data-action]').first().click();
          check(await page.locator('#decision-dialog .roll-screen').count() === 1, 'S21: direct attack did not produce a roll');
          continue;
        }
        const targets = page.locator('.board-cell.legal-cell');
        if (await targets.count()) { observed.add(phase + ' cell cue'); await targets.first().click(); continue; }
      }
      if (await page.locator('.spent-unit .unit-availability svg').count()) observed.add(phase + ' unavailable icon');
    }
    const end = page.locator('.phase-end [data-action]');
    if (await end.count()) { await end.click(); continue; }
    await page.clock.fastForward(1500);
  }
  for (const required of ['separate hand rows', 'Maniobra ready icon', 'Maniobra cell cue', 'Combate ready icon', 'mage edge', 'foreground: Elige el efecto', 'legal Scrap once; populated separate zones count grave -1 exile +1', 'C04 resolves without die', 'M03 resolves without die', 'M04 foreground grave choice', 'winner: Ada gana']) {
    check(observed.has(required), 'bounded traversal did not reach ' + required);
  }
  findings.push('bounded public-control traversal: ' + [...observed].join(', '));
  return findings;
}
