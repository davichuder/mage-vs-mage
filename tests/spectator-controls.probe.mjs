import assert from 'node:assert/strict';

export async function probe(page, origin, expected = true) {
  await page.addInitScript(() => {
    let seed = 74;
    Math.random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
    const original = window.setTimeout;
    window.spectatorProbeDelays = [];
    window.setTimeout = (callback, delay, ...args) => {
      window.spectatorProbeDelays.push(delay);
      return original(callback, delay, ...args);
    };
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(origin);
  await page.getByRole('button', { name: 'Observar bots', exact: true }).click();
  await page.getByRole('button', { name: 'Observar duelo', exact: true }).click();

  const handle = await page.$('[data-spectator-speed]');
  assert.equal(await handle.evaluate(el => el.type), 'range');
  assert.equal(await handle.getAttribute('aria-valuetext'), 'x1');
  assert.equal(await handle.inputValue(), '2');
  assert.equal(await handle.getAttribute('min'), '0');
  assert.equal(await handle.getAttribute('max'), '5');
  assert.equal(await handle.getAttribute('step'), '1');
  assert.equal(await page.getByRole('slider', { name: /Velocidad/ }).count(), 1);
  assert.equal(await handle.evaluate(el => getComputedStyle(el).getPropertyValue('--range-fill').trim()), '0');
  const trackRules = await page.evaluate(() => {
    const collect = rules => [...rules].flatMap(rule => [rule, ...(rule.cssRules ? collect(rule.cssRules) : [])]);
    return [...document.styleSheets].flatMap(sheet => collect(sheet.cssRules))
      .filter(rule => rule.selectorText?.includes('.spectator-speed::-') && rule.selectorText.includes('-track'))
      .map(rule => rule.style.background);
  });
  assert.ok(trackRules.length >= 1);
  for (const background of trackRules) assert.match(background, /linear-gradient\(to right, var\(--color-info\), var\(--color-accent\), var\(--color-primary\), (?:rgb\(213, 132, 107\)|#d5846b)\)/);
  await page.evaluate(() => { window.spectatorProbeDelays = []; });
  await handle.evaluate(el => { el.value = '3'; el.dispatchEvent(new Event('input', { bubbles: true })); });
  assert.deepEqual(await page.evaluate(() => window.spectatorProbeDelays), []);
  assert.equal(await handle.getAttribute('aria-valuetext'), 'x2');
  await handle.focus();
  await page.waitForTimeout(1200);
  const retained = await handle.evaluate(element =>
    element.isConnected &&
    element === document.querySelector('[data-spectator-speed]') &&
    element === document.activeElement,
  );
  assert.equal(retained, expected);
  assert.equal(await handle.getAttribute('aria-valuetext'), 'x2');
  assert.equal(await page.locator('[data-spectator-speed-value]').textContent(), 'x2');

  await page.getByRole('button', { name: 'Pausar', exact: true }).click();
  const before = await page.locator('.table-area').innerHTML();
  for (const [index, multiplier, delay] of [[0, 'x0.25', 2000], [1, 'x0.5', 1000], [2, 'x1', 500], [3, 'x2', 250], [4, 'x3', 500 / 3], [5, 'x4', 125]]) {
    await handle.evaluate((el, value) => { el.value = String(value); el.dispatchEvent(new Event('input', { bubbles: true })); }, index);
    assert.equal(await handle.getAttribute('aria-valuetext'), multiplier);
    assert.equal(await page.locator('[data-spectator-speed-value]').textContent(), multiplier);
    const labelLayout = await page.locator('label[for="spectator-speed"]').evaluate(label => {
      const text = document.createRange();
      text.selectNodeContents(label.firstChild);
      return { display: getComputedStyle(label).display, labelTop: text.getBoundingClientRect().top, valueTop: label.querySelector('output').getBoundingClientRect().top };
    });
    assert.equal(labelLayout.display, 'block');
    assert.equal(labelLayout.labelTop, labelLayout.valueTop);
    assert.equal(await page.locator('.table-area').innerHTML(), before);
    await page.evaluate(() => { window.spectatorProbeDelays = []; });
    await page.getByRole('button', { name: 'Reanudar', exact: true }).click();
    assert.ok((await page.evaluate(() => window.spectatorProbeDelays)).includes(delay), `scheduled ${delay} ms for ${multiplier}`);
    await page.getByRole('button', { name: 'Pausar', exact: true }).click();
  }
  await handle.focus();
  await page.keyboard.press('ArrowLeft');
  assert.equal(await handle.getAttribute('aria-valuetext'), 'x3');
  await page.waitForTimeout(600);
  assert.equal(await page.locator('.table-area').innerHTML(), before);
  await page.setViewportSize({ width: 360, height: 800 });
  const box = await handle.boundingBox();
  assert.ok(box.width > 0 && box.x >= 0 && box.x + box.width <= 360);
}
