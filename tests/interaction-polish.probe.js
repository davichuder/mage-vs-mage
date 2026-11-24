async (page) => {
  const check = (value, message) => { if (!value) throw Error(message); };
  try { await page.clock.install(); } catch { /* The host may already have installed it. */ }
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('http://127.0.0.1:5173');
  check(await page.locator('#south-name, #north-name').count() === 0, 'S1: names must follow mode selection');
  await page.locator('[data-start="hotseat"]').click();
  check(await page.locator('input[required]').count() === 2, 'S1: both names required');
  await page.locator('[data-local-setup] button[type="submit"]').click();
  check(await page.locator('[data-local-setup]').count() === 1, 'S1: empty names cannot start');
  await page.locator('#south-name').fill('   ');
  await page.locator('#north-name').fill('Lin');
  await page.locator('[data-local-setup] button[type="submit"]').click();
  check(await page.locator('[data-local-setup]').count() === 1, 'S1: whitespace names cannot start');
  await page.locator('#south-name').fill('Ada');
  await page.locator('[data-local-setup] button[type="submit"]').click();
  check(await page.locator('.die-owner').filter({ hasText: 'Ada' }).count() > 0, 'S1: named match starts');
  check(await page.locator('dialog[open] .roll-screen').count() === 1, 'S12: dice are modal');
  check(await page.locator('.roll-screen').getByText('Tirando los dados', { exact: true }).count() === 1, 'dice: rolling copy has no duration');
  check(await page.locator('#decision-dialog [data-restart], #decision-dialog [data-exit]').count() === 0, 'dice: no duplicate match controls');
  check(await page.locator('#decision-dialog').evaluate(el => el.contains(document.activeElement)), 'S12: focus enters modal');
  check(await page.locator('[data-roll-next]').count() === 0, 'S11: no early confirmation');
  const firstFrame = await page.locator('.rolling').first().innerHTML();
  await page.clock.fastForward(100);
  check(await page.locator('.rolling').first().innerHTML() !== firstFrame, 'S11: pips change');
  await page.clock.fastForward(1900);
  check(await page.locator('[data-roll-next]').count() === 1, 'S8: result waits for acknowledgment');
  await page.locator('[data-roll-next]').click();
  while (await page.locator('#decision-dialog').count()) {
    await page.clock.fastForward(2000);
    await page.locator('[data-roll-next]').click();
  }
  await page.locator('[data-ready]').click();
  await page.locator('.command-panel [data-action]').first().click();
  check(await page.locator('.game-card .card-description').count() === 0, 'S13: descriptions belong in information only');
  check(await page.locator('.game-card .card-availability').count() === 0, 'hand: grouped cards must not repeat availability');
  check(await page.locator('.game-card .card-illustration .unit-token').count() > 0, 'hand: creature icon must show its board token');
  check(await page.locator('.game-card [data-info-card]').first().innerText() === 'i', 'S13: compact information button');
  check(await page.locator('.scrap-options').count() === 0, 'S14: unavailable Scrap must not appear');
  await page.locator('[data-info-card]').first().click();
  check(await page.locator('#reference-dialog[open] .inspector-stats').count() === 1, 'S13: information remains discoverable');
  check(await page.locator('#reference-dialog [data-board-example]').count() === 0, 'info: redundant board example');
  await page.locator('#reference-dialog [aria-label="Cerrar"]').click();
  return { specs: ['S1', 'S8', 'S11', 'S12', 'S13', 'S14'], result: 'passed' };
}
