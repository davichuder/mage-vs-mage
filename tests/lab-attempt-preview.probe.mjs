// Run in an isolated Playwright browser context against the local Vite server.
async (page, baseUrl = 'http://127.0.0.1:5175') => {
  {
    const context = await page.context().browser().newContext({ viewport: page.viewportSize() ?? undefined });
    const p = await context.newPage();
    p.setDefaultTimeout(10000);
    let release;
    let held = false;
    const gate = new Promise(resolve => { release = resolve; });
    try {
      await p.goto(new URL('/lab.html', baseUrl).href, { timeout: 10000 });
      await p.locator('#setup [type=submit]:enabled').waitFor();
      await p.route('**/src/lab.ts*', async route => {
        held = true;
        await gate;
        await route.continue();
      });
      await p.reload({ waitUntil: 'commit', timeout: 10000 });
      await p.waitForFunction(() => performance.getEntriesByName('first-contentful-paint').length > 0, null, { timeout: 10000 });
      const display = await p.locator('#setup').evaluate(element => getComputedStyle(element).display);
      if (!held) throw Error('lab.ts was not held at first contentful paint');
      if (display !== 'grid') throw Error(`setup display at first contentful paint: expected grid, got ${display}`);
      if (!await p.locator('#setup [type=submit]').isDisabled()) throw Error('Start enabled before hydration');
      release();
      await p.locator('select[name="size"] option').first().waitFor({ state: 'attached' });
      await p.locator('#setup [type=submit]:enabled').waitFor();
      await p.locator('select[name="mode"]').selectOption('pair');
      if (!await p.locator('select[name="botA"]').isEnabled()) throw Error('setup controls did not initialize');
    } finally {
      release();
      await context.close();
    }
  }
  const context = await page.context().browser().newContext();
  await context.addInitScript(() => {
    window.previewWorkerCalls = 0;
    window.previewSeedCalls = 0;
    const OriginalWorker = window.Worker;
    window.Worker = class extends OriginalWorker {
      constructor(...args) { window.previewWorkerCalls++; super(...args); }
    };
    const original = Crypto.prototype.getRandomValues;
    Crypto.prototype.getRandomValues = function (array) {
      if (array instanceof Uint32Array && array.length === 1) window.previewSeedCalls++;
      return original.call(this, array);
    };
  });
  const p = await context.newPage();
  const check = (ok, message) => { if (!ok) throw Error(message); };
  const results = [];
  const presets = [['30', '17,9'], ['97', '10'], ['385', '5'], ['9604', '1']];
  const labels = totals => presets.map(([value, margin], i) => ({ value, text: `±${margin} % de error · ${Number(value).toLocaleString('es-ES', { useGrouping: 'always' })}/config. · ${totals[i]} total` }));
  const all = labels(['750', '2.425', '9.625', '240.100']);
  const distinct = labels(['60', '194', '770', '19.208']);
  const mirror = labels(['30', '97', '385', '9.604']);
  try {
    await p.goto(new URL('/lab.html', baseUrl).href);
    await p.locator('#setup [type=submit]:enabled').waitFor();
    const initialReport = await p.locator('#results').innerText();
    const verify = async (label, expected, selected, saved = false) => {
      const state = await p.evaluate(async () => {
        const { readLab, withLabDatabase } = await import('/src/game/lab-storage.ts');
        return {
          options: [...document.querySelector('select[name="size"]').options].map(item => ({ value: item.value, text: item.textContent })),
          selected: document.querySelector('select[name="size"]').value,
          preview: !!document.querySelector('#setup-preview'),
          counts: ['processed', 'completed', 'failed', 'total', 'limited', 'cancelled'].map(id => Number(document.querySelector(`#count-${id}`).textContent)),
          progress: document.querySelector('#progress').value, percent: document.querySelector('#progress-percent').textContent.trim(),
          seed: document.querySelector('input[name="seed"]').value,
          workers: window.previewWorkerCalls, seedCalls: window.previewSeedCalls,
          stored: await withLabDatabase(readLab),
        };
      });
      check(JSON.stringify(state.options) === JSON.stringify(expected) && state.selected === selected && !state.preview, `${label}: ${JSON.stringify(state)}`);
      if (!saved) {
        check(state.counts.every(n => n === 0) && state.progress === 0 && state.percent === '0 %' && state.seed === '' && state.workers === 0 && state.seedCalls === 0 && !state.stored && await p.locator('#setup [type=submit]').isEnabled(), `${label} started or changed state: ${JSON.stringify(state)}`);
        check(await p.locator('#results').innerText() === initialReport, `${label}: report changed`);
      }
      results.push(label);
    };
    await verify('default', all, '30');
    for (const [value] of presets) {
      await p.locator('select[name="size"]').selectOption(value);
      await verify(`all ${value}`, all, value);
      await p.locator('select[name="mode"]').selectOption('pair');
      await verify(`distinct ${value}`, distinct, value);
      await p.locator('select[name="botA"]').selectOption('medium');
      await verify(`mirror via A ${value}`, mirror, value);
      await p.locator('select[name="botB"]').selectOption('easy');
      await verify(`distinct via B ${value}`, distinct, value);
      await p.locator('select[name="botB"]').selectOption('medium');
      await verify(`mirror via B ${value}`, mirror, value);
      await p.locator('select[name="botA"]').selectOption('easy');
      await p.locator('select[name="mode"]').selectOption('all');
    }
    await p.evaluate(async () => {
      const { withLabDatabase, writeLab, labRevision } = await import('/src/game/lab-storage.ts');
      await withLabDatabase(db => writeLab(db, { replace: true, batch: { id: 'options-restore-probe', revision: labRevision, config: { gamesPerPair: 385, seed: 42, bots: ['medium', 'medium'] }, total: 385, state: 'pending' } }));
    });
    await p.reload();
    await p.locator('#resume:visible:enabled').waitFor();
    check(await p.locator('#setup [type=submit]').isDisabled(), 'Saved batch allowed Start');
    await verify('restored mirror', mirror, '385', true);
    check(await p.locator('select[name="mode"]').inputValue() === 'pair' && await p.locator('select[name="botA"]').inputValue() === 'medium' && await p.locator('select[name="botB"]').inputValue() === 'medium', 'restored controls');
    const restoredState = await p.evaluate(async () => {
      const { readLab, withLabDatabase } = await import('/src/game/lab-storage.ts');
      return { stored: await withLabDatabase(readLab), report: document.querySelector('#results').textContent, progress: document.querySelector('#progress').value, percent: document.querySelector('#progress-percent').textContent, counts: document.querySelector('#counts').textContent };
    });
    const mode = p.locator('select[name="mode"]');
    check(await mode.isDisabled(), 'Restored paused mode is editable');
    await mode.focus();
    check(!await mode.evaluate(element => element === document.activeElement), 'Disabled mode received focus');
    await p.keyboard.press('ArrowUp');
    check(await mode.inputValue() === 'pair', 'Keyboard changed disabled mode');
    await verify('mirror remains locked after restore', mirror, '385', true);
    const afterChange = await p.evaluate(async () => {
      const { readLab, withLabDatabase } = await import('/src/game/lab-storage.ts');
      return { stored: await withLabDatabase(readLab), report: document.querySelector('#results').textContent, progress: document.querySelector('#progress').value, percent: document.querySelector('#progress-percent').textContent, counts: document.querySelector('#counts').textContent };
    });
    check(JSON.stringify(restoredState) === JSON.stringify(afterChange), 'disabled setup interaction altered saved report, progress, percent or counts');
    await p.locator('#cancel').click();
    await p.locator('#clear-results:enabled').waitFor();
    await p.locator('#clear-results').click();
    await p.locator('#clear-dialog').getByRole('button', { name: 'Limpiar resultados', exact: true }).click();
    await p.locator('#setup [type=submit]:enabled').waitFor();
    await mode.selectOption('all');
    await verify('all after clear', all, '385');
    return results;
  } finally { await context.close(); }
};
