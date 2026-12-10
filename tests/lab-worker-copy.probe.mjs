// Run against the real lab in isolated Playwright browser contexts.
async (page, baseUrl = 'http://127.0.0.1:5175') => {
const browser = page.context().browser();
const states = [];
const copy = [];
const check = (condition, message) => { if (!condition) throw new Error(message); };
{
  for (const width of [375, 1280]) for (const threads of [1, 24]) {
    const context = await browser.newContext({ viewport: { width, height: 900 } });
    try {
      await context.addInitScript(value => Object.defineProperty(navigator, 'hardwareConcurrency', { value, configurable: true }), threads);
      const page = await context.newPage();
      await page.goto(new URL('/lab.html', baseUrl).href);
      await page.locator('#setup [type=submit]:enabled').waitFor();
      const select = page.getByLabel('Procesos simultáneos');
      const state = await select.evaluate(element => ({
        label: element.parentElement.firstChild.textContent.trim(),
        options: Array.from(element.options, option => ({ value: option.value, text: option.text })),
        selected: element.value,
        disabled: element.disabled,
      }));
      state.selections = [];
      for (const value of ['', '1', String(threads)]) {
        await select.selectOption(value);
        state.selections.push(await select.inputValue());
      }
      states.push({ width, threads, ...state });
      copy.push({ width, threads, count: await page.getByText('Hilos disponibles según el navegador:', { exact: false }).count() });
    } finally { await context.close(); }
  }
  console.log(JSON.stringify({ states, copy }));
  for (const state of states) {
    check(state.label === 'Procesos simultáneos', 'worker label changed');
    const expected = [{ value: '', text: `Automático (${Math.max(1, Math.floor(state.threads / 2))})` }, ...Array.from({ length: state.threads }, (_, i) => ({ value: String(i + 1), text: String(i + 1) }))];
    check(JSON.stringify(state.options) === JSON.stringify(expected), 'worker options changed');
    check(state.selected === '' && !state.disabled, 'worker default or enabled state changed');
    check(JSON.stringify(state.selections) === JSON.stringify(['', '1', String(state.threads)]), 'worker selection changed');
  }
  for (const item of copy) check(item.count === 0, `unexpected worker copy at ${item.width}px, ${item.threads} threads`);
  return states;
}
}
