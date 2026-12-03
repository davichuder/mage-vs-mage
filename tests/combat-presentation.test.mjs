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
export const boardForProbe = state => { game = state; return board(); };
export const composedForProbe = (state, uid) => { game = state; selectedUnit = uid; return board() + commandPanel(); };`;
    return { format: 'module', source: stripTypeScriptTypes(source), shortCircuit: true };
  },
});
const { boardForProbe, composedForProbe, referenceForProbe } = await import('../src/main.ts');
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

test('doomed deadline agrees across board and inspector until the creature is removed', () => {
  let state = createGame('hotseat');
  state.phase = 'combat'; state.active = 1;
  state.players[0].turns = 2; state.players[1].turns = 2;
  const unit = makeUnit({ id: 'C01', uid: 'doomed' }, 0, 6, 0);
  unit.printed = { doomed: 3 }; unit.resPenalty = 1;
  const healthy = makeUnit({ id: 'C01', uid: 'healthy' }, 0, 7, 0);
  state.units = [unit, healthy];
  const cell = (html, number) => html.match(new RegExp(`<button[^>]*data-cell="${number}"[\\s\\S]*?</button>`))[0];
  const check = deadline => {
    const html = composedForProbe(state, 'doomed');
    const doomedCell = cell(html, 6);
    const text = `Condenada: se destruye al final de ${deadline}, salvo destrucción anterior`;
    assert.ok(html.includes(`<br>${text}`), 'inspector deadline');
    assert.ok(doomedCell.includes(`title="${text}" aria-label="Condenada"`), 'skull title');
    assert.ok(doomedCell.match(/aria-label="([^"]+)"/)[1].includes(text), 'cell accessible name');
    assert.match(doomedCell, /Hendidura 1/);
    assert.doesNotMatch(cell(html, 7), /Condenada|☠/);
    assert.doesNotMatch(composedForProbe(state, 'healthy'), /<br>Condenada:/);
  };
  check('su próximo turno propio');
  state.active = 0; state.players[0].turns = 3;
  check('este turno');
  state = applyAction(state, { type: 'end' });
  assert.equal(state.phase, 'discard');
  check('este turno');
  state = applyAction(state, { type: 'end' });
  assert.equal(state.units.some(piece => piece.card.uid === 'doomed'), false);
  const after = composedForProbe(state, 'healthy');
  assert.doesNotMatch(cell(after, 6), /Condenada|☠/);
  assert.doesNotMatch(cell(after, 7), /Condenada|☠/);
  assert.doesNotMatch(after, /<br>Condenada:/);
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
