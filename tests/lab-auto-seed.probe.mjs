// Evaluate this async expression with a Playwright page and the local Vite base URL.
async (page, baseUrl = 'http://127.0.0.1:5175') => {
  const check = (ok, message) => { if (!ok) throw new Error(message); };
  const generated = 2468135790;
  const browser = page.context().browser();
  const results = [];
  const newPage = async () => {
    const context = await browser.newContext();
    await context.addInitScript(value => {
      const original = Crypto.prototype.getRandomValues;
      window.seedRandomCalls = [];
      Crypto.prototype.getRandomValues = function (array) {
        if (array instanceof Uint32Array && array.length === 1) {
          window.seedRandomCalls.push(value);
          array[0] = value;
          return array;
        }
        return original.call(this, array);
      };
    }, generated);
    const p = await context.newPage();
    await p.goto(new URL('/lab.html', baseUrl).href);
    await p.locator('#setup [type=submit]:enabled').waitFor();
    return { context, p };
  };
  const calls = p => p.evaluate(() => window.seedRandomCalls.length);
  const seed = p => p.locator('#batch-seed').innerText();
  const stop = async p => {
    await p.locator('#cancel:enabled').click();
    await p.locator('#status').filter({ hasText: 'Tanda cancelada' }).waitFor({ timeout: 120000 });
  };
  for (const input of ['', '0', '4294967295']) {
    const { context, p } = await newPage();
    try {
      const field = p.locator('input[name="seed"]');
      check(await field.inputValue() === '' && await field.isEditable(), `Initial seed must be blank and editable (${input || 'blank'})`);
      check(await calls(p) === 0, 'Seed generated before starting');
      await p.locator('select[name="mode"]').selectOption('pair');
      await p.locator('select[name="botA"]').selectOption('easy');
      await p.locator('select[name="botB"]').selectOption('easy');
      await p.locator('select[name="size"]').selectOption('9604');
      await p.locator('select[name="workers"]').selectOption('1');
      for (const invalid of ['-1', '4294967296', '1.5']) {
        await field.fill(invalid);
        check(!(await field.evaluate(el => el.checkValidity())), `Native validation accepted ${invalid}`);
        await p.locator('#setup [type=submit]').click();
        check(await seed(p) === '—' && await calls(p) === 0, `Invalid ${invalid} started a batch or generated a seed`);
      }
      await field.fill(input);
      // A real click must be allowed by native form validation, including for blank.
      await p.locator('#setup [type=submit]').click();
      await p.locator('#status').filter({ hasText: 'Simulación en curso' }).waitFor({ timeout: 120000 });
      const expected = input || String(generated);
      check(await seed(p) === expected, `Started seed for ${input || 'blank'}: ${await seed(p)}`);
      check(await calls(p) === (input ? 0 : 1), `Unexpected generator calls for ${input || 'blank'}: ${await calls(p)}`);
      check(await p.locator('#count-total').innerText() === '9604', 'Start did not create the expected batch');
      await stop(p);
      const progress = await p.locator('#progress').evaluate(el => ({ value: el.value, max: el.max }));
      await p.reload();
      await p.locator('#status').filter({ hasText: 'Tanda cancelada' }).waitFor();
      check(await seed(p) === expected && await field.inputValue() === expected, `Reload lost seed ${expected}`);
      const restored = await p.locator('#progress').evaluate(el => ({ value: el.value, max: el.max }));
      check(JSON.stringify(restored) === JSON.stringify(progress), `Reload lost progress: ${JSON.stringify({ progress, restored })}`);
      check(await calls(p) === 0, 'Reload regenerated the seed');
      results.push({ input, expected, progress });
    } finally { await context.close(); }
  }
  const { context, p } = await newPage();
  try {
    await p.evaluate(async () => {
      const { withLabDatabase, writeLab, labRevision } = await import('/src/game/lab-storage.ts');
      const { planBatch } = await import('/src/game/simulation.ts');
      const config = { gamesPerPair: 9604, seed: 0, bots: ['easy', 'easy'] };
      await withLabDatabase(db => writeLab(db, { replace: true, batch: { id: 'auto-seed-resume-probe', revision: labRevision, config, total: 9604, state: 'pending' }, record: { ...planBatch(config)[0], status: 'failed' } }));
    });
    await p.reload();
    await p.locator('#resume:visible').waitFor();
    check(await seed(p) === '0' && await p.locator('input[name="seed"]').inputValue() === '0', 'Pending seed was not restored');
    check(await p.locator('#progress').evaluate(el => el.value) === 1, 'Pending progress was not restored');
    check(await calls(p) === 0, 'Loading pending batch generated a seed');
    await p.locator('select[name="workers"]').selectOption('1');
    await p.locator('#resume').click();
    await p.locator('#resume-dialog').getByRole('button', { name: 'Continuar' }).click();
    await p.locator('#status').filter({ hasText: 'Simulación en curso' }).waitFor({ timeout: 120000 });
    check(await seed(p) === '0' && await p.locator('#progress').evaluate(el => el.value) >= 1, 'Resume changed seed or lost progress');
    check(await calls(p) === 0, 'Resume regenerated the seed');
    await stop(p);
    await p.reload();
    await p.locator('#status').filter({ hasText: 'Tanda cancelada' }).waitFor();
    check(await seed(p) === '0' && await p.locator('#progress').evaluate(el => el.value) >= 1, 'Resumed checkpoint did not retain seed and progress');
    check(await calls(p) === 0, 'Reload after resume regenerated the seed');
    results.push({ resume: '0' });
  } finally { await context.close(); }
  return results;
};
