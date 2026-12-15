// Evaluate this async expression with a Playwright page and the local Vite base URL.
async (page, baseUrl = 'http://127.0.0.1:5175') => {
  const browser = page.context().browser(), failures = [], results = [];
  const check = (ok, message) => { if (!ok) throw Error(message); };
  const run = async (name, test) => {
    const context = await browser.newContext();
    await context.addInitScript(() => {
      window.probeWorkers = 0;
      window.probeTransactions = 0;
      const transaction = IDBDatabase.prototype.transaction;
      IDBDatabase.prototype.transaction = function (...args) { window.probeTransactions++; return transaction.apply(this, args); };
      const NativeWorker = window.Worker;
      window.Worker = class extends NativeWorker {
        constructor(...args) { super(...args); window.probeWorkers++; }
      };
    });
    const p = await context.newPage();
    let nativePrompt = false;
    p.on('dialog', dialog => { nativePrompt = true; void dialog.dismiss(); });
    try {
      await p.goto(new URL('/lab.html', baseUrl).href);
      await p.locator('#setup [type=submit]:enabled').waitFor();
      await test(p, context);
      check(!nativePrompt, 'Native browser dialog appeared');
      results.push(`PASS ${name}`);
    } catch (error) { failures.push(`FAIL ${name}: ${error.message}`); }
    finally { await context.close(); }
  };
  const read = p => p.evaluate(async () => {
    const { withLabDatabase, readLab } = await import('/src/game/lab-storage.ts');
    return withLabDatabase(readLab);
  });
  const seed = async (p, state = 'pending', incompatible = false, count = 1, revision) => {
    await p.evaluate(async ({ state, incompatible, count, revision }) => {
      const { withLabDatabase, writeLab, labRevision } = await import('/src/game/lab-storage.ts');
      const { planBatch } = await import('/src/game/simulation.ts');
      const config = { gamesPerPair: 30, seed: 55, bots: ['easy', 'easy'] };
      const batch = { id: 'saved-actions', revision: revision ?? (incompatible ? 2147483647 : labRevision), config, total: 30, state };
      await withLabDatabase(async db => {
        await writeLab(db, { replace: true, batch });
        for (const job of planBatch(config).slice(0, count)) await writeLab(db, { record: { ...job, status: 'failed' } });
      });
    }, { state, incompatible, count, revision });
    await p.reload();
    await p.locator('#count-processed').filter({ hasText: new RegExp(`^${count}$`) }).waitFor();
  };
  const dialog = p => p.locator('dialog[open]:not(#clear-dialog)');
  const open = async p => {
    await p.locator('#resume').click();
    check(await dialog(p).isVisible(), 'Continue did not open a game dialog');
  };
  const confirm = p => dialog(p).getByRole('button', { name: 'Continuar', exact: true }).click();
  await run('empty batch starts without native prompt', async p => {
    check(!await read(p), 'Unexpected saved batch');
    await p.locator('[name=mode]').selectOption('pair');
    await p.locator('[name=botA]').selectOption('easy');
    await p.locator('[name=botB]').selectOption('easy');
    await p.locator('[name=workers]').selectOption('1');
    await p.locator('#setup [type=submit]').click();
    await p.locator('#status').filter({ hasText: 'Simulación en curso' }).waitFor({ timeout: 120000 });
    check(!!(await read(p))?.batch.id, 'Start did not save a batch');
  });
  for (const unavailable of ['locks', 'storage', 'worker-error']) {
    await run(`fresh ${unavailable} failure remains memory-only`, async (p, context) => {
      await context.addInitScript(unavailable => {
        window.probeNativeOpen = indexedDB.open;
        if (unavailable === 'locks') Object.defineProperty(navigator, 'locks', { value: undefined });
        else indexedDB.open = () => { throw Error('storage unavailable'); };
        const NativeWorker = Worker;
        window.Worker = class extends NativeWorker {
          constructor(url, options) {
            if (!String(url).includes('simulation.worker.ts')) { super(url, options); return; }
            const source = `
              if (${JSON.stringify(unavailable)} === 'locks') Object.defineProperty(navigator, 'locks', { value: undefined });
              else indexedDB.open = () => { throw Error('storage unavailable'); };
              if (${JSON.stringify(unavailable)} === 'worker-error') {
                const send = self.postMessage.bind(self);
                let injected = false;
                self.postMessage = message => {
                  send(message);
                  if (!injected && message.type === 'started') { injected = true; send({ type: 'error', error: 'volatile probe failure' }); }
                };
              }
              const queued = [];
              self.onmessage = event => queued.push(event);
              await import(${JSON.stringify(String(url))});
              const handler = self.onmessage;
              for (const event of queued) handler(event);
            `;
            const blob = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
            super(blob, options);
            URL.revokeObjectURL(blob);
          }
        };
      }, unavailable);
      await p.reload();
      await p.locator('#setup [type=submit]:enabled').waitFor();
      await p.locator('[name=mode]').selectOption('pair');
      await p.locator('[name=botA]').selectOption('easy');
      await p.locator('[name=botB]').selectOption('easy');
      await p.locator('[name=workers]').selectOption('1');
      await p.locator('[name=size]').selectOption('9604');
      await p.locator('#setup [type=submit]').click();
      if (unavailable === 'worker-error') {
        await p.locator('#status').filter({ hasText: 'Simulación detenida (sin guardar): volatile probe failure' }).waitFor({ timeout: 20000 });
        check(await p.locator('#status').textContent() === 'Simulación detenida (sin guardar): volatile probe failure', 'Volatile failure status changed');
        check(!await p.locator('#pause').isVisible() && !await p.locator('#resume').isVisible(), 'Stopped volatile run offered Pause or Continue');
      } else {
        await p.locator('#status').filter({ hasText: 'Simulación en curso (sin guardar)' }).waitFor({ timeout: 20000 });
        if (unavailable === 'locks') check(!await read(p), 'Memory-only run wrote a checkpoint');
        check(await p.locator('#clear-results').isDisabled(), 'Clear enabled during memory-only run');
        check(!await p.locator('#pause').isVisible(), 'Memory-only run offered durable Pause');
        await p.locator('#cancel').click();
      }
      await p.locator('#cancel').waitFor({ state: 'hidden', timeout: 120000 });
      check(await p.locator('#setup [type=submit]').isDisabled() && await p.locator('#clear-results').isEnabled(), 'Volatile terminal must block Start and offer Clear');
      check((await p.locator('#status').innerText()).includes('sin guardar'), 'Volatile result claimed durable storage');
      const beforeCounts = await p.locator('#counts dd').allTextContents();
      const beforeFailures = await p.locator('#failures').innerText();
      const beforeSeed = await p.locator('#batch-seed').textContent();
      const workerCount = await p.evaluate(() => window.probeWorkers);
      await p.locator('#setup').evaluate(form => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
      check(await p.evaluate(() => window.probeWorkers) === workerCount, 'Direct submit started over volatile results');
      const transactions = await p.evaluate(() => window.probeTransactions);
      const modal = p.locator('#clear-dialog');
      for (const action of ['cancel', 'escape']) {
        await p.locator('#clear-results').click();
        if (action === 'cancel') await modal.getByRole('button', { name: 'Cancelar', exact: true }).click(); else await p.keyboard.press('Escape');
        await p.waitForFunction(() => !document.querySelector('#clear-dialog').open);
        await modal.waitFor({ state: 'hidden' });
        check(await p.locator('#clear-results').evaluate(el => el === document.activeElement), 'Volatile Clear dismissal lost focus');
        check(JSON.stringify(await p.locator('#counts dd').allTextContents()) === JSON.stringify(beforeCounts), 'Volatile Clear dismissal changed counts');
        check(await p.locator('#failures').innerText() === beforeFailures && await p.locator('#batch-seed').textContent() === beforeSeed, 'Volatile Clear dismissal changed results or batch');
        if (unavailable === 'worker-error') check(await p.locator('#status').textContent() === 'Simulación detenida (sin guardar): volatile probe failure', 'Dismissal changed volatile failure');
        check(await p.locator('#setup [type=submit]').isDisabled(), 'Volatile Clear dismissal enabled Start');
      }
      await p.locator('#clear-results').click();
      await modal.getByRole('button', { name: 'Limpiar resultados', exact: true }).click();
      await p.locator('#setup [type=submit]:enabled').waitFor();
      check(await p.locator('#count-processed').textContent() === '0', 'Volatile Clear left results');
      check(await p.evaluate(() => window.probeTransactions) === transactions, 'Volatile Clear accessed IndexedDB');
      const saved = await p.evaluate(async () => {
        const open = indexedDB.open;
        indexedDB.open = window.probeNativeOpen;
        try { const { withLabDatabase, readLab } = await import('/src/game/lab-storage.ts'); return await withLabDatabase(readLab); }
        finally { indexedDB.open = open; }
      });
      check(!saved, 'Volatile Clear left or wrote a checkpoint');
    });
  }
  await run('start racing with another tab preserves saved batch', async (p, context) => {
    const other = await context.newPage();
    await other.goto(new URL('/lab.html', baseUrl).href);
    await seed(other);
    const before = JSON.stringify(await read(other));
    await p.locator('[name=mode]').selectOption('pair');
    await p.locator('[name=botA]').selectOption('easy');
    await p.locator('[name=botB]').selectOption('easy');
    await p.locator('[name=workers]').selectOption('1');
    await p.locator('#setup [type=submit]').click();
    await p.locator('#status').filter({ hasText: 'cambió en otra pestaña' }).waitFor({ timeout: 10000 });
    check(JSON.stringify(await read(other)) === before, 'Racing Start replaced saved results');
    await other.close();
  });
  await run('saved resumable batch excludes start and direct submit', async p => {
    await seed(p);
    const before = JSON.stringify(await read(p));
    check(await p.locator('#setup [type=submit]').isDisabled(), 'Start is enabled with a saved resumable batch');
    await p.locator('#setup').evaluate(form => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    check(await p.evaluate(() => window.probeWorkers) === 0, 'Direct submit started a worker');
    check(JSON.stringify(await read(p)) === before, 'Direct submit changed saved results');
  });
  for (const [state, incompatible] of [['finished', false], ['cancelled', false], ['pending', true]]) {
    await run(`${state}${incompatible ? ' incompatible' : ''} offers clear only`, async p => {
      await seed(p, state, incompatible);
      check(await p.locator('#setup [type=submit]').isDisabled(), 'Start allowed with saved results');
      check(!await p.locator('#resume').isVisible(), 'Nonresumable batch offered Continue');
      check(await p.locator('#clear-results').isEnabled(), 'Clear unavailable');
    });
  }
  for (const revision of [7, 8]) {
    await run(`revision ${revision} results survive reload and require explicit clear`, async p => {
      await seed(p, 'pending', false, 1, revision);
      const before = JSON.stringify(await read(p));
      check(await p.locator('#count-processed').textContent() === '1', 'Saved result not visible');
      check(await p.locator('#setup [type=submit]').isDisabled(), 'Start enabled for incompatible batch');
      check(!await p.locator('#resume').isVisible() || await p.locator('#resume').isDisabled(), 'Continue enabled for incompatible batch');
      await p.locator('#setup').evaluate(form => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
      check(await p.evaluate(() => window.probeWorkers) === 0 && JSON.stringify(await read(p)) === before, 'Submit changed incompatible batch');
      await p.reload();
      await p.locator('#count-processed').filter({ hasText: /^1$/ }).waitFor();
      check(JSON.stringify(await read(p)) === before, 'Reload changed incompatible results');
      await p.locator('#clear-results').click();
      await p.locator('#clear-dialog').getByRole('button', { name: 'Limpiar resultados', exact: true }).click();
      await p.locator('#setup [type=submit]:enabled').waitFor();
      check(!await read(p) && await p.locator('#count-processed').textContent() === '0', 'Explicit clear did not remove fixture');
    });
  }
  await run('pending batch with all records offers no Continue', async p => {
    await seed(p, 'pending', false, 30);
    check(!await p.locator('#resume').isVisible(), 'Complete pending checkpoint offered Continue');
    check(await p.locator('#clear-results').isEnabled(), 'Clear unavailable');
  });
  await run('worker rejects start against saved ID', async p => {
    await seed(p);
    const before = JSON.stringify(await read(p));
    const reply = await p.evaluate(() => new Promise(resolve => {
      const worker = new Worker('/src/game/simulation.worker.ts', { type: 'module' });
      worker.onmessage = event => { worker.terminate(); resolve(event.data); };
      worker.postMessage({ type: 'start', expected: 'saved-actions', config: { gamesPerPair: 30, seed: 55, bots: ['easy', 'easy'] }, workers: 1 });
    }));
    check(reply.type === 'error', `Worker accepted Start: ${reply.type}`);
    check(JSON.stringify(await read(p)) === before, 'Worker Start replaced saved results');
  });
  await run('direct submit is rejected with saved batch', async p => {
    await seed(p);
    const before = JSON.stringify(await read(p));
    await p.locator('#setup').evaluate(form => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    check(await p.evaluate(() => window.probeWorkers) === 0, 'Direct submit started a worker');
    check(JSON.stringify(await read(p)) === before, 'Direct submit changed saved results');
  });
  await run('Continue cancel and Escape preserve checkpoint and counts', async p => {
    await seed(p);
    const before = JSON.stringify(await read(p));
    for (const action of ['cancel', 'escape']) {
      const transactions = await p.evaluate(() => window.probeTransactions);
      await open(p);
      check(await dialog(p).getAttribute('aria-labelledby') && await dialog(p).getAttribute('aria-describedby'), 'Dialog lacks accessible name or description');
      check(await dialog(p).getByRole('button', { name: 'Cancelar' }).evaluate(el => el === document.activeElement), 'Cancel was not focused');
      if (action === 'cancel') await dialog(p).getByRole('button', { name: 'Cancelar' }).click();
      else await p.keyboard.press('Escape');
      check(!await dialog(p).isVisible(), `${action} did not close dialog`);
      check(await p.locator('#resume').evaluate(el => el === document.activeElement), `${action} did not restore focus`);
      check(await p.evaluate(() => window.probeWorkers) === 0, `${action} created a worker`);
      check(await p.evaluate(() => window.probeTransactions) === transactions, `${action} accessed storage`);
      check(JSON.stringify(await read(p)) === before, `${action} changed checkpoint`);
      check(await p.locator('#count-processed').textContent() === '1', `${action} changed count`);
    }
    await p.reload();
    await p.locator('#resume:visible').waitFor();
    check(JSON.stringify(await read(p)) === before && await p.locator('#count-processed').textContent() === '1', 'Dismissed checkpoint did not survive reload');
  });
  await run('Continue confirmation retains ID and records through reload', async p => {
    await seed(p, 'pending', false, 29);
    const before = await read(p);
    await p.locator('[name=workers]').selectOption('1');
    await open(p);
    check(JSON.stringify(await read(p)) === JSON.stringify(before), 'Opening dialog changed checkpoint');
    check(await p.evaluate(() => window.probeWorkers) === 0, 'Opening dialog created a worker');
    await confirm(p);
    await p.locator('#status').filter({ hasText: 'Tanda finalizada' }).waitFor({ timeout: 120000 });
    await p.reload();
    await p.locator('#count-processed').filter({ hasText: /^30$/ }).waitFor();
    const after = await read(p);
    check(after.batch.id === before.batch.id && after.records.length === 30 && JSON.stringify(after.records.slice(0, 29)) === JSON.stringify(before.records), 'Resume lost identity or records');
  });
  for (const change of ['replacement', 'finished', 'incompatible', 'checkpoint']) {
    await run(`delayed Continue with ${change}`, async (p, context) => {
      await seed(p, 'pending', false, 28);
      await p.locator('[name=workers]').selectOption('1');
      await open(p);
      const other = await context.newPage();
      await other.goto(new URL('/lab.html', baseUrl).href);
      await other.evaluate(async change => {
        const { withLabDatabase, readLab, writeLab } = await import('/src/game/lab-storage.ts');
        const { planBatch } = await import('/src/game/simulation.ts');
        await withLabDatabase(async db => {
          const saved = await readLab(db);
          const batch = { ...saved.batch, ...(change === 'replacement' ? { id: 'replacement' } : change === 'finished' ? { state: 'finished' } : change === 'incompatible' ? { revision: 2147483647 } : {}) };
          await writeLab(db, change === 'replacement' ? { replace: true, batch } : { batch });
          if (change === 'replacement') for (const record of saved.records) await writeLab(db, { record });
          if (change === 'checkpoint') await writeLab(db, { record: { ...planBatch(batch.config)[28], status: 'failed' } });
        });
      }, change);
      const before = await read(p);
      await confirm(p);
      if (change === 'checkpoint') {
        await p.locator('#status').filter({ hasText: 'Tanda finalizada' }).waitFor({ timeout: 120000 });
        const after = await read(p);
        check(after.batch.id === before.batch.id && after.records.length === 30 && JSON.stringify(after.records.slice(0, 29)) === JSON.stringify(before.records), 'Same-ID checkpoint was not preserved');
      } else {
        await p.locator('#status').filter({ hasText: change === 'replacement' ? 'cambió en otra pestaña' : change === 'incompatible' ? 'El motor cambió' : 'no se puede continuar' }).waitFor({ timeout: 10000 });
        check(JSON.stringify(await read(p)) === JSON.stringify(before), `${change} changed saved results`);
      }
      await other.close();
    });
  }
  await run('clear modal cancel Escape and confirmation', async p => {
    await seed(p, 'finished');
    const before = JSON.stringify(await read(p)), modal = p.locator('#clear-dialog');
    for (const action of ['cancel', 'escape']) {
      await p.locator('#clear-results').click();
      check(await modal.isVisible(), 'Clear did not open #62 modal');
      check(await modal.getByRole('button', { name: 'Cancelar' }).evaluate(el => el === document.activeElement), 'Clear cancel not focused');
      if (action === 'cancel') await modal.getByRole('button', { name: 'Cancelar' }).click(); else await p.keyboard.press('Escape');
      check(await p.locator('#clear-results').evaluate(el => el === document.activeElement), 'Clear focus not restored');
      check(JSON.stringify(await read(p)) === before && await p.locator('#count-processed').textContent() === '1', 'Clear dismissal changed results');
    }
    await p.locator('#clear-results').click();
    await modal.getByRole('button', { name: 'Limpiar resultados' }).click();
    await p.locator('#count-processed').filter({ hasText: /^0$/ }).waitFor();
    await p.locator('#setup [type=submit]:enabled').waitFor();
    check(!await read(p), 'Clear did not remove saved batch');
    await p.reload();
    await p.locator('#setup [type=submit]:enabled').waitFor();
    check(!await read(p) && await p.locator('#count-processed').textContent() === '0', 'Clear did not survive reload');
  });
  if (failures.length) throw Error(`${results.length} passed, ${failures.length} failed\n${[...results, ...failures].join('\n')}`);
  return results;
};
