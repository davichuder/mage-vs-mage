import assert from 'node:assert/strict';

async function checkCentered(page) {
  const row = page.locator('.spectator-buttons:visible');
  const [rowBox, first, last] = await Promise.all([
    row.boundingBox(), row.getByRole('button').first().boundingBox(), row.getByRole('button').last().boundingBox(),
  ]);
  assert.ok(rowBox && first && last && Math.abs((first.x + last.x + last.width) / 2 - (rowBox.x + rowBox.width / 2)) < 1, 'button group centered in control row');
}

async function checkOrder(page, finished = false) {
  const selectors = finished
    ? ['.victory-panel label[for="spectator-speed"]', '.victory-panel [data-spectator-speed]', '.victory-panel .spectator-buttons']
    : ['.bot-status h2', '.bot-status p', '.bot-status label[for="spectator-speed"]', '.bot-status [data-spectator-speed]', '.bot-status .spectator-buttons'];
  const order = await page.evaluate(selectors => {
    const nodes = selectors.map(selector => document.querySelector(selector));
    return nodes.every((node, i) => node && (!i || (nodes[i - 1].compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING) && nodes[i - 1].getBoundingClientRect().bottom <= node.getBoundingClientRect().top));
  }, selectors);
  assert.ok(order, 'spectator elements follow requested DOM and visual order');
}

export async function probeHistorical(historical, origin) {
    await historical.addInitScript(() => {
      let seed = 109;
      Math.random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
    });
    await historical.clock.install();
    await historical.goto(origin);
    await historical.getByRole('button', { name: 'Observar bots', exact: true }).click();
    await historical.getByRole('button', { name: 'Observar duelo', exact: true }).click();
    await historical.getByRole('slider', { name: /Velocidad/ }).press('End');
    const grave = historical.locator('[data-zone="1"][data-zone-kind="grave"]');
    for (let i = 0; i < 500 && await grave.textContent() !== 'Cementerio 1'; i++) await historical.clock.fastForward(125);
    assert.equal(await grave.textContent(), 'Cementerio 1');
    const previous = historical.getByRole('button', { name: 'Paso anterior', exact: true });
    for (let i = 0; i < 30 && await grave.textContent() !== 'Cementerio 0'; i++) await previous.click();
    assert.equal(await grave.textContent(), 'Cementerio 0');
    await grave.click();
    const dialog = historical.locator('#reference-dialog');
    await dialog.waitFor();
    assert.equal(await dialog.getByText('Vacío', { exact: true }).count(), 1);
    assert.equal(await dialog.locator('.zone-card').count(), 0);
    await historical.keyboard.press('Escape');
    await historical.getByRole('button', { name: 'Reanudar', exact: true }).click();
    for (let i = 0; i < 2000 && !await historical.locator('.victory-panel').isVisible(); i++) await historical.clock.fastForward(125);
    await historical.locator('.victory-panel').waitFor();
    for (const width of [1280, 1440, 360]) {
      await historical.setViewportSize({ width, height: 900 });
      await checkCentered(historical);
      await checkOrder(historical, true);
    }
}

export async function probe(page, origin, expected = true) {
  await page.addInitScript(() => {
    let seed = 74;
    window.spectatorRandomCalls = 0;
    Math.random = () => { window.spectatorRandomCalls++; return ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32); };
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

  const previous = page.getByRole('button', { name: 'Paso anterior', exact: true });
  const pause = page.getByRole('button', { name: 'Pausar', exact: true });
  const next = page.getByRole('button', { name: 'Paso siguiente', exact: true });
  assert.equal(await previous.count(), 1);
  assert.equal(await pause.count(), 1);
  assert.equal(await next.count(), 1);
  const checkTitles = async controls => {
    for (const [button, title] of controls) {
      assert.equal(await button.getAttribute('title'), title);
      const hitTitle = await button.evaluate(element => {
        const box = element.getBoundingClientRect();
        return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)?.closest('[title]')?.getAttribute('title');
      });
      assert.equal(hitTitle, title);
    }
  };
  await checkTitles([[previous, 'Paso anterior'], [pause, 'Pausar'], [next, 'Paso siguiente']]);
  const playingBoxes = await Promise.all([previous, pause, next].map(button => button.boundingBox()));
  assert.ok(playingBoxes.every(box => box && Math.abs(box.y - playingBoxes[0].y) < 1));
  await checkCentered(page);
  await checkOrder(page);
  await pause.click();
  const resume = page.getByRole('button', { name: 'Reanudar', exact: true });
  const pausedBoxes = await Promise.all([previous, resume, next].map(button => button.boundingBox()));
  assert.ok(pausedBoxes.every(box => box && Math.abs(box.y - playingBoxes[0].y) < 1));
  await checkCentered(page);
  await checkOrder(page);
  assert.equal(await page.locator('[data-spectator-title]').textContent(), 'Duelo en pausa');
  await checkTitles([[previous, 'Paso anterior'], [resume, 'Reanudar'], [next, 'Paso siguiente']]);
  await resume.click();
  assert.equal(await page.locator('[data-spectator-title]').textContent(), 'Los bots están jugando');
  await page.setViewportSize({ width: 1440, height: 900 });
  const playing1440 = await Promise.all([previous, pause, next].map(button => button.boundingBox()));
  assert.ok(playing1440.every(box => box && Math.abs(box.y - playing1440[0].y) < 1));
  await checkCentered(page);
  await checkOrder(page);
  await pause.click();
  const paused1440 = await Promise.all([previous, resume, next].map(button => button.boundingBox()));
  assert.ok(paused1440.every(box => box && Math.abs(box.y - playing1440[0].y) < 1));
  await checkCentered(page);
  await checkOrder(page);
  await resume.click();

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
  await checkCentered(page);

  const snapshot = async () => ({ table: await page.locator('.table-area').innerHTML(), chronicle: await page.locator('.chronicle').innerHTML() });
  const advance = async () => {
    await next.click();
    await next.waitFor({ state: 'attached' });
    await page.waitForFunction(() => !document.querySelector('[data-spectator-step]').disabled);
  };
  let first, frontier;
  for (let i = 0; i < 30; i++) {
    const before = await snapshot();
    await advance();
    first = await snapshot();
    await advance();
    frontier = await snapshot();
    if (before.chronicle !== first.chronicle && first.chronicle !== frontier.chronicle) break;
  }
  assert.notEqual(first.chronicle, frontier.chronicle);
  const calls = await page.evaluate(() => window.spectatorRandomCalls);
  await previous.click();
  assert.deepEqual(await snapshot(), first);
  await next.click();
  await page.waitForFunction(expected => document.querySelector('.chronicle').innerHTML === expected, frontier.chronicle);
  assert.deepEqual(await snapshot(), frontier);
  assert.equal(await page.evaluate(() => window.spectatorRandomCalls), calls);
  while (await previous.isEnabled()) await previous.click();
  assert.equal(await previous.isDisabled(), true);
  await page.getByRole('button', { name: 'Reanudar', exact: true }).click();
  await page.waitForFunction(expected => document.querySelector('.chronicle').innerHTML === expected, frontier.chronicle, { timeout: 30000 });
  assert.deepEqual(await snapshot(), frontier);
  assert.equal(await page.evaluate(() => window.spectatorRandomCalls), calls);
  await page.waitForFunction(expected => document.querySelector('.chronicle').innerHTML !== expected, frontier.chronicle);
  await page.getByRole('button', { name: 'Pausar', exact: true }).click();
}
