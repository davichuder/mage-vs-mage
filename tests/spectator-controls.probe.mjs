import assert from 'node:assert/strict';

export async function probe(page, origin, expected = true) {
  await page.goto(origin);
  await page.getByRole('button', { name: 'Observar bots', exact: true }).click();
  await page.getByRole('button', { name: 'Observar duelo', exact: true }).click();

  const handle = await page.$('[data-spectator-speed]');
  await handle.focus();
  await page.waitForTimeout(1200);
  const retained = await handle.evaluate(element =>
    element.isConnected &&
    element === document.querySelector('[data-spectator-speed]') &&
    element === document.activeElement,
  );
  assert.equal(retained, expected);
}
