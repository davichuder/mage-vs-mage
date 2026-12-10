// Evaluate this async expression with a Playwright page and the local Vite base URL.
async (page, baseUrl = 'http://127.0.0.1:5175') => {
  const browser = page.context().browser(), results = [], failures = [];
  const check = (ok, message) => { if (!ok) throw Error(message); };
  const read = p => p.evaluate(async () => {
    const { withLabDatabase, readLab } = await import('/src/game/lab-storage.ts');
    return withLabDatabase(readLab);
  });
  const seed = async (p, state = 'pending', incompatible = false, count = 1) => {
    await p.evaluate(async ({ state, incompatible, count }) => {
      const { withLabDatabase, writeLab, labRevision } = await import('/src/game/lab-storage.ts');
      const { planBatch } = await import('/src/game/simulation.ts');
      const config = { gamesPerPair: 30, seed: 55, bots: ['easy', 'easy'] };
      const batch = { id: 'action-states', revision: incompatible ? 2147483647 : labRevision, config, total: 30, state };
      await withLabDatabase(async db => {
        await writeLab(db, { replace: true, batch });
        for (const job of planBatch(config).slice(0, count)) await writeLab(db, { record: { ...job, status: 'failed' } });
      });
    }, { state, incompatible, count });
    await p.reload();
    await p.locator('#count-processed').filter({ hasText: new RegExp(`^${count}$`) }).waitFor();
  };
  const run = async (name, test, init) => {
    const context = await browser.newContext();
    if (init) await context.addInitScript(init);
    let nativeDialog = false;
    context.on('page', current => current.on('dialog', dialog => { nativeDialog = true; void dialog.dismiss(); }));
    const p = await context.newPage();
    try {
      await p.goto(new URL('/lab.html', baseUrl).href);
      await p.locator('#setup [type=submit]:enabled').waitFor();
      await test(p, context);
      check(!nativeDialog, 'Native browser dialog appeared');
      results.push(`PASS ${name}`);
    } catch (error) { failures.push(`FAIL ${name}: ${error.message}`); }
    finally { await context.close(); }
  };
  // Assert real visible buttons, their order, enabled state and exact labels together.
  const actions = async (p, expected) => {
    const actual = await p.locator('#setup .actions button:visible').evaluateAll(buttons => buttons.map(button => ({ label: button.textContent.trim(), enabled: !button.disabled })));
    check(JSON.stringify(actual) === JSON.stringify(expected), `Actions differ: ${JSON.stringify(actual)}; expected ${JSON.stringify(expected)}`);
    const enabled = actual.filter(button => button.enabled).map(button => button.label);
    check(new Set(enabled).size === enabled.length, 'Duplicate actionable buttons');
  };
  const button = (label, enabled) => ({ label, enabled });
  const terminal = [button('Iniciar simulación', false), button('Limpiar resultados', true)];
  const paused = [button('Cancelar', true), button('Continuar', true), button('Limpiar resultados', false)];
  const counts = p => p.locator('#counts dd').allTextContents();

  for (const count of [0, 1]) await run(`saved pending batch with ${count} records gates Clear and cancels after reload`, async p => {
    await seed(p, 'pending', false, count);
    const before = await read(p), beforeCounts = await counts(p);
    // Keep both RED observations independent, even when the first rule fails.
    const problems = [];
    if (await p.locator('#clear-results').isEnabled()) problems.push('Clear enabled for resumable pending batch');
    if (!await p.locator('#cancel').isVisible() || !await p.locator('#cancel').isEnabled()) problems.push('Cancel missing or disabled for resumable pending batch');
    check(!problems.length, problems.join('; '));
    await actions(p, paused);
    await p.locator('#clear-results').evaluate(button => button.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    check(!await p.locator('#clear-dialog').isVisible(), 'Bypassed disabled Clear opened a dialog');
    check(JSON.stringify(await read(p)) === JSON.stringify(before), 'Bypassed Clear changed the checkpoint');
    await p.locator('#cancel').click();
    await p.locator('#status').filter({ hasText: /cancelad/i }).waitFor();
    const after = await read(p);
    check(after.batch.id === before.batch.id && after.batch.state === 'cancelled', 'Cancel did not terminate the same batch');
    check(JSON.stringify(after.records) === JSON.stringify(before.records), 'Cancel changed the committed prefix or invented a result');
    check(JSON.stringify(await counts(p)) === JSON.stringify(beforeCounts), 'Cancel changed counts');
    check(!after.records.some(record => record.status === 'cancelled'), 'Cancel invented a cancelled result');
    check(await p.evaluate(() => window.probeWorkers) === 0, 'Paused Cancel started a simulation worker');
    await actions(p, terminal);
    await p.reload();
    await p.locator('#clear-results:enabled').waitFor();
    check(JSON.stringify(await read(p)) === JSON.stringify(after) && JSON.stringify(await counts(p)) === JSON.stringify(beforeCounts), 'Cancelled batch did not survive reload');
    await p.locator('#clear-results').click();
    await p.keyboard.press('Escape');
    check(JSON.stringify(await read(p)) === JSON.stringify(after), 'Clear Escape changed cancelled batch');
    await p.locator('#clear-results').click();
    await p.locator('#clear-dialog').getByRole('button', { name: 'Limpiar resultados', exact: true }).click();
    await p.locator('#setup [type=submit]:enabled').waitFor();
    check(!await read(p), 'Confirmed terminal Clear did not remove cancelled batch');
  }, () => {
    window.probeWorkers = 0;
    const NativeWorker = Worker;
    window.Worker = class extends NativeWorker { constructor(...args) { super(...args); window.probeWorkers++; } };
  });
  await run('S7 hydration locks setup until the empty form is ready', async (p, context) => {
    await context.addInitScript(() => {
      if (sessionStorage.getItem('hydration-probe-released')) return;
      indexedDB.open = () => { window.hydrationProbeWaiting = true; return new EventTarget(); };
    });
    await p.reload();
    await p.waitForFunction(() => window.hydrationProbeWaiting);
    const problems = [];
    if (!await p.locator('#batch-state').isVisible() || !/cargando/i.test(await p.locator('#batch-state').textContent() || '')) problems.push('Loading state not visible');
    for (const name of ['mode', 'botA', 'botB', 'size', 'seed', 'workers']) if (!await p.locator(`[name=${name}]`).isDisabled()) problems.push(`Loading: ${name} editable`);
    if (!await p.locator('#setup [type=submit]').isDisabled()) problems.push('Loading: Start enabled');
    await p.evaluate(() => sessionStorage.setItem('hydration-probe-released', 'yes'));
    await p.reload();
    await p.locator('#setup [type=submit]:enabled').waitFor();
    for (const name of ['mode', 'size', 'seed', 'workers']) if (await p.locator(`[name=${name}]`).isDisabled()) problems.push(`Empty: ${name} disabled`);
    for (const name of ['botA', 'botB']) if (!await p.locator(`[name=${name}]`).isDisabled()) problems.push(`Empty all-mode: ${name} enabled`);
    await p.locator('[name=mode]').selectOption('pair');
    for (const name of ['botA', 'botB']) if (await p.locator(`[name=${name}]`).isDisabled()) problems.push(`Empty pair-mode: ${name} disabled`);
    check(!problems.length, problems.join('; '));
  });
  await run('empty batch', async p => {
    check(!await read(p), 'Unexpected saved batch');
    await actions(p, [button('Iniciar simulación', true), button('Limpiar resultados', false)]);
  });
  await run('running batch', async p => {
    await p.locator('[name=mode]').selectOption('pair');
    await p.locator('[name=botA]').selectOption('easy');
    await p.locator('[name=botB]').selectOption('easy');
    await p.locator('[name=workers]').selectOption('1');
    await p.locator('#setup [type=submit]').click();
    await p.locator('#status').filter({ hasText: 'Simulación en curso' }).waitFor({ timeout: 120000 });
    await actions(p, [button('Cancelar', true), button('Pausar', true), button('Limpiar resultados', false)]);
  }, () => {
    const NativeWorker = Worker;
    window.Worker = class extends NativeWorker {
      constructor(url, options) {
        if (!String(url).includes('simulation.worker.ts')) { super(url, options); return; }
        const source = `
          const NativeWorker = self.Worker;
          self.Worker = class extends NativeWorker {
            postMessage(message) { if (message.type !== 'match') super.postMessage(message); }
          };
          const queued = []; self.onmessage = event => queued.push(event);
          await import(${JSON.stringify(String(url))});
          const handler = self.onmessage; for (const event of queued) handler(event);
        `;
        const blob = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
        super(blob, options); URL.revokeObjectURL(blob);
      }
    };
  });
  for (const [state, incompatible, count] of [['finished', false, 1], ['cancelled', false, 1], ['pending', true, 1], ['pending', false, 30]]) {
    await run(`${state}${incompatible ? ' incompatible' : ''} with ${count} records can clear`, async p => {
      await seed(p, state, incompatible, count);
      const before = JSON.stringify(await read(p)), beforeCounts = await counts(p);
      await actions(p, terminal);
      const modal = p.locator('#clear-dialog');
      for (const dismissal of ['button', 'escape']) {
        await p.locator('#clear-results').click();
        check(await modal.isVisible(), 'Clear did not open game dialog');
        if (dismissal === 'button') await modal.getByRole('button', { name: 'Cancelar', exact: true }).click();
        else await p.keyboard.press('Escape');
        await p.waitForFunction(() => !document.querySelector('#clear-dialog').open);
        await modal.waitFor({ state: 'hidden' });
        check(!await modal.isVisible(), 'Clear dismissal did not close dialog');
        check(await p.locator('#clear-results').evaluate(el => el === document.activeElement), 'Clear dismissal did not restore focus');
        check(JSON.stringify(await read(p)) === before && JSON.stringify(await counts(p)) === JSON.stringify(beforeCounts), 'Clear dismissal changed saved data or counts');
      }
      await p.locator('#clear-results').click();
      await modal.getByRole('button', { name: 'Limpiar resultados', exact: true }).click();
      await p.locator('#setup [type=submit]:enabled').waitFor();
      check(!await read(p), 'Confirmed clear did not remove saved batch');
      await p.reload();
      await p.locator('#setup [type=submit]:enabled').waitFor();
      check(!await read(p) && await p.locator('#count-processed').textContent() === '0', 'Clear did not survive reload');
    });
  }
  for (const change of ['replacement', 'same-id-pending']) await run(`stale Clear dialog rejects ${change}`, async (p, context) => {
    await seed(p, 'finished');
    await p.locator('#clear-results').click();
    const other = await context.newPage();
    await other.goto(new URL('/lab.html', baseUrl).href);
    await other.evaluate(async change => {
      const { withLabDatabase, readLab, writeLab } = await import('/src/game/lab-storage.ts');
      await withLabDatabase(async db => {
        const saved = await readLab(db);
        await writeLab(db, { batch: { ...saved.batch, ...(change === 'replacement' ? { id: 'replacement' } : { state: 'pending' }) } });
      });
    }, change);
    const before = JSON.stringify(await read(other));
    await p.locator('#clear-dialog').getByRole('button', { name: 'Limpiar resultados', exact: true }).click();
    await p.locator('#status').filter({ hasText: 'cambió en otra pestaña' }).waitFor();
    check(JSON.stringify(await read(other)) === before, 'Stale Clear changed current batch');
    await other.close();
  });
  await run('paused Cancel rejects a busy lock and same-ID terminal change', async (p, context) => {
    await seed(p);
    const before = JSON.stringify(await read(p));
    const other = await context.newPage();
    await other.goto(new URL('/lab.html', baseUrl).href);
    await other.evaluate(() => {
      window.probeLocked = false;
      void navigator.locks.request('mage-vs-mage-lab', async () => {
        window.probeLocked = true;
        await new Promise(resolve => { window.releaseProbeLock = resolve; });
      });
    });
    await other.waitForFunction(() => window.probeLocked);
    await p.locator('#cancel').click();
    await p.locator('#status').filter({ hasText: 'Otra pestaña está usando el laboratorio.' }).waitFor();
    check(JSON.stringify(await read(p)) === before, 'Busy lock changed the pending batch');
    await other.evaluate(() => window.releaseProbeLock());
    await other.evaluate(() => navigator.locks.request('mage-vs-mage-lab', async () => {
      const { withLabDatabase, readLab, writeLab } = await import('/src/game/lab-storage.ts');
      await withLabDatabase(async db => { const saved = await readLab(db); await writeLab(db, { batch: { ...saved.batch, state: 'finished' } }); });
    }));
    const terminalBefore = JSON.stringify(await read(other));
    await p.locator('#cancel').click();
    await p.locator('#status').filter({ hasText: 'no se puede cancelar' }).waitFor();
    check(JSON.stringify(await read(other)) === terminalBefore, 'Same-ID terminal batch changed after stale Cancel');
    await other.close();
  });
  await run('stale paused Cancel preserves replacement', async (p, context) => {
    await seed(p);
    const other = await context.newPage();
    await other.goto(new URL('/lab.html', baseUrl).href);
    await other.evaluate(async () => {
      const { withLabDatabase, readLab, writeLab } = await import('/src/game/lab-storage.ts');
      await withLabDatabase(async db => { const saved = await readLab(db); await writeLab(db, { batch: { ...saved.batch, id: 'replacement' } }); });
    });
    const before = JSON.stringify(await read(other));
    await p.locator('#cancel').click();
    await p.locator('#status').filter({ hasText: 'cambió en otra pestaña' }).waitFor();
    check(JSON.stringify(await read(other)) === before, 'Stale Cancel changed replacement');
    await other.close();
  });
  await run('stale tab cannot replace a saved pending batch', async (p, context) => {
    const other = await context.newPage();
    await other.goto(new URL('/lab.html', baseUrl).href);
    await other.locator('#setup [type=submit]:enabled').waitFor();
    await seed(other);
    const before = JSON.stringify(await read(other));
    await p.locator('[name=mode]').selectOption('pair');
    await p.locator('[name=botA]').selectOption('easy');
    await p.locator('[name=botB]').selectOption('easy');
    await p.locator('[name=workers]').selectOption('1');
    await p.locator('#setup [type=submit]').click();
    await p.locator('#status').filter({ hasText: 'cambió en otra pestaña' }).waitFor({ timeout: 10000 });
    check(JSON.stringify(await read(other)) === before, 'Stale Start changed saved batch');
    await other.close();
  });
  // S7 contract: #batch-state is a visible, dedicated state near the action row;
  // simple Spanish state labels suffice, while #status retains its detailed live message.
  await run('S7 visible state and semantic action colors', async p => {
    const problems = [];
    const state = async (pattern, description) => {
      const indicator = p.locator('#batch-state');
      if (!await indicator.isVisible() || !pattern.test(await indicator.textContent() || '')) problems.push(`Missing visible ${description} state`);
      else if (!await indicator.evaluate(el => !!el.closest('#setup') && el !== document.querySelector('#status'))) problems.push('State not dedicated to setup actions');
    };
    const colors = async () => {
      const actual = await p.locator('#setup .actions button:visible').evaluateAll(buttons => buttons.map(b => ({ label: b.textContent.trim(), classes: [...b.classList] })));
      for (const b of actual) {
        const color = b.classes.some(c => /^btn-(primary|secondary|accent|info|success|warning|error)$/.test(c));
        if (b.label === 'Cancelar' ? !b.classes.includes('btn-error') : !color) problems.push(`Missing semantic color for ${b.label}`);
      }
    };
    await state(/sin tanda/i, 'empty'); await colors();
    for (const [savedState, incompatible, pattern, description] of [
      ['pending', false, /pausad/i, 'paused'], ['cancelled', false, /cancelad/i, 'cancelled'],
      ['finished', false, /finalizad/i, 'finished'], ['pending', true, /no disponible|incompatible|error/i, 'unavailable'],
    ]) {
      await seed(p, savedState, incompatible);
      await state(pattern, description); await colors();
    }
    check(!problems.length, problems.join('; '));
  });
  await run('S7 running and paused setup locks with adjustable processes', async p => {
    const problems = [];
    const locked = async (stage, workersDisabled) => {
      for (const name of ['mode', 'botA', 'botB', 'size', 'seed']) if (!await p.locator(`[name=${name}]`).isDisabled()) problems.push(`${stage}: ${name} editable`);
      if (await p.locator('[name=workers]').isDisabled() !== workersDisabled) problems.push(`${stage}: processes availability incorrect`);
    };
    await p.locator('[name=mode]').selectOption('pair');
    await p.locator('[name=botA]').selectOption('easy'); await p.locator('[name=botB]').selectOption('easy');
    await p.locator('[name=seed]').fill('55'); await p.locator('[name=workers]').selectOption('1');
    await p.locator('#setup [type=submit]').click();
    await p.locator('#status').filter({ hasText: 'Simulación en curso' }).waitFor({ timeout: 120000 });
    await locked('running', true);
    const indicator = p.locator('#batch-state');
    if (!await indicator.isVisible() || !/curso|ejecuci[oó]n/i.test(await indicator.textContent() || '')) problems.push('Missing running state');
    if (!await p.locator('#cancel').evaluate(el => el.classList.contains('btn-error'))) problems.push('Running Cancel is not red');
    await p.locator('#pause').click(); await p.locator('#resume:visible:enabled').waitFor();
    await locked('paused', false);
    if (await p.locator('[name=seed]').inputValue() !== '55') problems.push('Pause changed seed');
    const selected = await p.locator('[name=workers] option[value="2"]').count() ? '2' : '';
    await p.locator('[name=workers]').selectOption(selected);
    const expectedWorkers = selected ? Number(selected) : await p.evaluate(() => Math.max(1, Math.floor((navigator.hardwareConcurrency || 1) / 2)));
    await p.locator('#resume').click();
    await p.locator('#resume-dialog').getByRole('button', { name: 'Continuar', exact: true }).click();
    await p.locator('#status').filter({ hasText: 'Simulación en curso' }).waitFor({ timeout: 120000 });
    if (await p.evaluate(() => window.probeCommands.filter(c => c.type === 'resume').at(-1)?.workers) !== expectedWorkers) problems.push('Continue did not apply selected processes');
    check(!problems.length, problems.join('; '));
  }, () => {
    const NativeWorker = Worker; window.probeCommands = [];
    window.Worker = class extends NativeWorker {
      constructor(url, options) {
        if (!String(url).includes('simulation.worker.ts')) { super(url, options); return; }
        const source = `const NativeWorker = self.Worker; self.Worker = class extends NativeWorker { postMessage(message) { if (message.type !== 'match') super.postMessage(message); } }; const queued = []; self.onmessage = event => queued.push(event); await import(${JSON.stringify(String(url))}); const handler = self.onmessage; for (const event of queued) handler(event);`;
        const blob = URL.createObjectURL(new Blob([source], { type: 'text/javascript' })); super(blob, options); URL.revokeObjectURL(blob);
      }
      postMessage(message, ...args) { window.probeCommands.push(message); return super.postMessage(message, ...args); }
    };
  });
  await run('S7 hydrated paused and terminal setup stays locked until successful Clear', async p => {
    const problems = [];
    const locked = async (stage, workersDisabled) => {
      for (const name of ['mode', 'botA', 'botB', 'size', 'seed']) if (!await p.locator(`[name=${name}]`).isDisabled()) problems.push(`${stage}: ${name} editable`);
      if (await p.locator('[name=workers]').isDisabled() !== workersDisabled) problems.push(`${stage}: processes availability incorrect`);
    };
    await seed(p); await locked('hydrated paused', false);
    await p.locator('#cancel').click(); await p.locator('#clear-results:enabled').waitFor();
    await locked('cancelled', true);
    const before = JSON.stringify(await read(p)), countBefore = await counts(p), seedBefore = await p.locator('[name=seed]').inputValue();
    const preferences = await p.locator('#setup [name]').evaluateAll(els => Object.fromEntries(els.filter(el => el.name !== 'seed').map(el => [el.name, el.value])));
    await p.locator('#clear-results').click(); await p.keyboard.press('Escape');
    await p.locator('#clear-dialog').waitFor({ state: 'hidden' });
    if (await p.locator('[name=seed]').inputValue() !== seedBefore || JSON.stringify(await read(p)) !== before || JSON.stringify(await counts(p)) !== JSON.stringify(countBefore)) problems.push('Escape changed seed, data or counts');
    await p.locator('#clear-results').click(); await p.locator('#clear-dialog').getByRole('button', { name: 'Limpiar resultados', exact: true }).click();
    await p.locator('#setup [type=submit]:enabled').waitFor();
    if (await p.locator('[name=seed]').inputValue() !== '') problems.push('Confirmed Clear retained seed');
    if (JSON.stringify(await p.locator('#setup [name]').evaluateAll(els => Object.fromEntries(els.filter(el => el.name !== 'seed').map(el => [el.name, el.value])))) !== JSON.stringify(preferences)) problems.push('Clear changed other setup preferences');
    for (const name of ['mode', 'size', 'seed', 'workers']) if (await p.locator(`[name=${name}]`).isDisabled()) problems.push(`Cleared: ${name} disabled`);
    await p.locator('[name=mode]').selectOption('pair');
    for (const name of ['botA', 'botB']) if (await p.locator(`[name=${name}]`).isDisabled()) problems.push(`Cleared pair: ${name} disabled`);
    check(!problems.length, problems.join('; '));
  });
  await run('S7 failed Clear preserves seed and stored data', async (p, context) => {
    await seed(p, 'finished');
    const originalSeed = await p.locator('[name=seed]').inputValue(), beforeCounts = await counts(p);
    await p.locator('#clear-results').click();
    const other = await context.newPage(); await other.goto(new URL('/lab.html', baseUrl).href);
    await other.evaluate(async () => {
      const { withLabDatabase, readLab, writeLab } = await import('/src/game/lab-storage.ts');
      await withLabDatabase(async db => { const saved = await readLab(db); await writeLab(db, { batch: { ...saved.batch, id: 'replacement' } }); });
    });
    const before = JSON.stringify(await read(other));
    await p.locator('#clear-dialog').getByRole('button', { name: 'Limpiar resultados', exact: true }).click();
    await p.locator('#status').filter({ hasText: 'cambió en otra pestaña' }).waitFor();
    check(await p.locator('[name=seed]').inputValue() === originalSeed && JSON.stringify(await read(other)) === before && JSON.stringify(await counts(p)) === JSON.stringify(beforeCounts), 'Failed Clear changed seed, stored data or counts');
    await other.close();
  });
  await run('S7 volatile terminal Clear resets seed and reports no save', async p => {
    const problems = [];
    await p.locator('[name=mode]').selectOption('pair');
    await p.locator('[name=botA]').selectOption('easy'); await p.locator('[name=botB]').selectOption('easy');
    await p.locator('[name=seed]').fill('55'); await p.locator('[name=workers]').selectOption('1');
    await p.locator('[name=size]').selectOption('9604');
    await p.locator('#setup [type=submit]').click();
    await p.locator('#status').filter({ hasText: 'Simulación en curso (sin guardar)' }).waitFor({ timeout: 120000 });
    const indicator = p.locator('#batch-state');
    if (!await indicator.isVisible() || !/sin guardar/i.test(await indicator.textContent() || '')) problems.push('Volatile state does not report no save');
    await p.locator('#cancel').click(); await p.locator('#clear-results:enabled').waitFor({ timeout: 120000 });
    await p.locator('#clear-results').click(); await p.keyboard.press('Escape'); await p.locator('#clear-dialog').waitFor({ state: 'hidden' });
    if (await p.locator('[name=seed]').inputValue() !== '55') problems.push('Volatile Escape changed seed');
    await p.locator('#clear-results').click(); await p.locator('#clear-dialog').getByRole('button', { name: 'Limpiar resultados', exact: true }).click();
    await p.locator('#setup [type=submit]:enabled').waitFor();
    if (await p.locator('[name=seed]').inputValue() !== '') problems.push('Volatile confirmed Clear retained seed');
    check(!problems.length, problems.join('; '));
  }, () => {
    Object.defineProperty(navigator, 'locks', { value: undefined });
    const NativeWorker = Worker;
    window.Worker = class extends NativeWorker {
      constructor(url, options) {
        if (!String(url).includes('simulation.worker.ts')) { super(url, options); return; }
        // Match jobs must run: cancellation waits for in-flight work to settle.
        const source = `Object.defineProperty(navigator, 'locks', { value: undefined }); const queued = []; self.onmessage = event => queued.push(event); await import(${JSON.stringify(String(url))}); const handler = self.onmessage; for (const event of queued) handler(event);`;
        const blob = URL.createObjectURL(new Blob([source], { type: 'text/javascript' })); super(blob, options); URL.revokeObjectURL(blob);
      }
    };
  });
  if (failures.length) throw Error(`${results.length} passed, ${failures.length} failed\n${[...results, ...failures].join('\n')}`);
  return results;
};
