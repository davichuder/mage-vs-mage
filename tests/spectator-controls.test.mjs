import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('S9: spectator renders retain connected controls while refreshing the match', async () => {
  const source = await readFile(new URL('../src/main.ts', import.meta.url), 'utf8');
  assert.match(source, /updateSpectatorView\(app,/);
  const { updateSpectatorView } = await import('../src/game/spectator-controls.ts');
  const make = value => ({ innerHTML: value, textContent: value, disabled: false, getAttribute: () => value, setAttribute(name, value) { this[name] = value; }, parentElement: { getAttribute: () => value, setAttribute(name, value) { this[name] = value; } } });
  const selectors = ['.turn-panel', '.table-area', '.dice-panel', '.chronicle', '[data-spectator-notices]', '[data-spectator-effect]', '[data-spectator-title]', '[data-spectator-previous]', '[data-spectator-pause]', '[data-spectator-step]'];
  const current = Object.fromEntries(selectors.map(selector => [selector, make('old')]));
  const next = Object.fromEntries(selectors.map(selector => [selector, make('new')]));
  next['[data-spectator-step]'].disabled = true;
  const select = { isConnected: true, value: '50' };
  current['[data-spectator-speed]'] = select;
  const root = { querySelector: selector => current[selector] };
  const fresh = { querySelector: selector => next[selector] };
  assert.equal(updateSpectatorView(root, fresh), true);
  assert.equal(root.querySelector('[data-spectator-speed]'), select);
  assert.equal(select.isConnected, true);
  assert.equal(select.value, '50');
  assert.equal(current['.table-area'].innerHTML, 'new');
  assert.equal(current['[data-spectator-title]'].textContent, 'new');
  assert.equal(current['[data-spectator-pause]'].innerHTML, 'new');
  assert.equal(current['[data-spectator-pause]']['aria-label'], 'new');
  assert.equal(current['[data-spectator-pause]'].parentElement.title, 'new');
  assert.equal(current['[data-spectator-step]'].disabled, true);
});
