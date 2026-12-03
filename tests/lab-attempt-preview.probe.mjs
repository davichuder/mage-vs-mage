// Run in an isolated Playwright browser context against the local Vite server.
async (page, baseUrl = 'http://127.0.0.1:5175') => {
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
  try {
    await p.goto(new URL('/lab.html', baseUrl).href);
    await p.locator('#setup [type=submit]:enabled').waitFor();
    const preview = p.locator('#setup-preview');
    const verify = async (label, total, size, margin) => {
      check(await preview.isVisible(), `${label}: preview is not visible`);
      const state = await p.evaluate(() => {
        const preview = document.querySelector('#setup-preview');
        const setup = document.querySelector('#setup');
        const progress = document.querySelector('#progress');
        return {
          text: preview.textContent.replace(/\s+/g, ' ').trim(),
          nearControls: !!(preview.compareDocumentPosition(document.querySelector('[aria-labelledby="progress-title"]')) & Node.DOCUMENT_POSITION_FOLLOWING) &&
            (!!setup.contains(preview) || !!(setup.compareDocumentPosition(preview) & Node.DOCUMENT_POSITION_FOLLOWING)),
          counts: ['processed', 'completed', 'failed', 'total', 'limited', 'cancelled'].map(id => Number(document.querySelector(`#count-${id}`).textContent)),
          progress: progress.value, percent: document.querySelector('#progress-percent').textContent.trim(),
          seed: document.querySelector('input[name="seed"]').value,
          workers: window.previewWorkerCalls, seedCalls: window.previewSeedCalls,
        };
      });
      const hasNumber = number => new RegExp(`(?:^|[^\\d])${number}(?!\\d)`).test(state.text);
      check(state.nearControls && hasNumber(total) && hasNumber(size) && state.text.includes(`±${margin}`) && /pp|puntos porcentuales/i.test(state.text), `${label}: ${JSON.stringify(state)}`);
      check(state.counts.every(n => n === 0) && state.progress === 0 && state.percent === '0 %' && state.seed === '' && state.workers === 0 && state.seedCalls === 0 && await p.locator('#setup [type=submit]').isEnabled(), `${label} started or changed state: ${JSON.stringify(state)}`);
      results.push({ label, text: state.text });
    };
    await verify('default', '750', '30', '17,9');
    await p.locator('select[name="size"]').selectOption('97');
    await verify('all 97', '2\\.?425', '97', '10');
    await p.locator('select[name="mode"]').selectOption('pair');
    await verify('distinct 97', '194', '97', '10');
    await p.locator('select[name="botA"]').selectOption('medium');
    await verify('mirror via A', '97', '97', '10');
    await p.locator('select[name="botB"]').selectOption('easy');
    await verify('distinct via B', '194', '97', '10');
    await p.locator('select[name="botB"]').selectOption('medium');
    await verify('mirror via B', '97', '97', '10');
    await p.locator('select[name="botA"]').selectOption('easy');
    await verify('distinct via A', '194', '97', '10');
    await p.locator('select[name="size"]').selectOption('30');
    await verify('distinct 30', '60', '30', '17,9');
    await p.locator('select[name="mode"]').selectOption('all');
    await verify('all 30', '750', '30', '17,9');
    return results;
  } finally { await context.close(); }
};
