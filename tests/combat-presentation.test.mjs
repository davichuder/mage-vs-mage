import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { test } from 'node:test';
import { applyAction, createGame, makeUnit } from '../src/game/engine.ts';

const app = { innerHTML: '', querySelector: () => null, addEventListener() {} };
globalThis.document = { querySelector: selector => selector === '#app' ? app : null, addEventListener() {} };
const hooks = registerHooks({
  load(url, context, next) {
    if (url.endsWith('/src/style.css')) return { format: 'module', source: '', shortCircuit: true };
    if (!url.endsWith('/src/main.ts')) return next(url, context);
    const source = readFileSync(new URL(url), 'utf8') + `
export const referenceForProbe = id => cardReference(CARD_BY_ID[id]);
export const boardForProbe = state => { game = state; return board(); };`;
    return { format: 'module', source: stripTypeScriptTypes(source), shortCircuit: true };
  },
});
const { boardForProbe, referenceForProbe } = await import('../src/main.ts');
hooks.deregister();

test('board accessible name tracks the affected owner deadline and cleanup', () => {
  let state = createGame('hotseat');
  state.phase = 'combat'; state.active = 1;
  state.players[0].turns = 2; state.players[1].turns = 2;
  const unit = makeUnit({ id: 'C01', uid: 'u' }, 0, 6, 0);
  unit.resPenalty = 1; unit.stunUntil = 3; unit.bleedOn = 3;
  state.units = [unit];
  const label = () => boardForProbe(state).match(/data-cell="6"[^>]*aria-label="([^"]+)"/)[1];
  const before = label();
  assert.match(before.split('Hemorragia:')[0], /Vértigo:.*próximo turno propio/);
  assert.match(before.split('Hemorragia:')[1].split('Hendidura')[0], /próximo turno propio/);
  state.active = 0; state.players[0].turns = 3;
  const during = label();
  assert.match(during.split('Hemorragia:')[0], /Vértigo:.*este turno/);
  assert.match(during.split('Hemorragia:')[1].split('Hendidura')[0], /este turno/);
  assert.doesNotMatch(during, /próximo turno/);
  assert.match(during, /Hendidura 1/);
  state = applyAction(state, { type: 'end' });
  const after = label();
  assert.doesNotMatch(after, /Vértigo|Hemorragia/);
  assert.match(after, /Hendidura 1/);
});

test('printed effect descriptions explain concrete eligibility and criticals', () => {
  const anchor = referenceForProbe('N01');
  assert.match(anchor, /Con 4–5[^<]*Anclaje/);
  assert.match(anchor, /ataque[^<]*no esquivado/i);
  assert.match(anchor, /criatura enemiga[^<]*sobreviv/i);
  assert.match(anchor, /6[^<]*crítico[^<]*sin efecto impreso/i);
  const bloodlust = referenceForProbe('N02');
  assert.match(bloodlust, /Sed de sangre[^<]*atacante[^<]*sobreviv/i);
  const flame = referenceForProbe('N04');
  assert.match(flame, /3 RES[^<]*no[^<]*activa/i);
  assert.match(referenceForProbe('C01'), /Con 3–5, elige un efecto válido/);
});
