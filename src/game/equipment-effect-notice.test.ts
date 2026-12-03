import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { test } from 'node:test';
import { applyAction, createGame, legalActions, makeUnit } from './engine.ts';
import { seededRng } from './simulation.ts';

test('Manta de Nemea reports a blocked Hemorragia rather than a successful effect', async () => {
  const sheet = { addEventListener() {}, showModal() {}, querySelector: () => null };
  const app = {
    innerHTML: '',
    querySelector: (selector: string) => selector === '#decision-dialog' ? sheet : null,
    addEventListener() {},
    insertAdjacentHTML(_position: string, html: string) { this.innerHTML += html; },
  };
  const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { querySelector: (selector: string) => selector === '#app' ? app : null, addEventListener() {} },
  });
  const hooks = registerHooks({
    load(url, context, next) {
      if (url.endsWith('/src/style.css')) return { format: 'module', source: '', shortCircuit: true };
      if (!url.endsWith('/src/main.ts')) return next(url, context);
      const source = readFileSync(new URL(url), 'utf8') + `
export const effectProbe = state => {
  cancelTimers(); game = state; viewer = 0; stats = createMatchStats(state);
  perform({ type: 'effect', effect: 'bleed' });
  return game;
};
export const cleanupProbe = () => cancelTimers();`;
      return { format: 'module', source: stripTypeScriptTypes(source), shortCircuit: true };
    },
  });
  let cleanup: (() => void) | undefined;
  try {
    const probe = await import('../main.ts') as unknown as {
      effectProbe: (state: ReturnType<typeof createGame>) => ReturnType<typeof createGame>;
      cleanupProbe: () => void;
    };
    cleanup = probe.cleanupProbe;
    const strike = { type: 'attack', unit: 'a', target: 'b', attackType: 'physical' } as const;
    const blocked = 'Manta de Nemea previene el estado.';
    const applied = 'Efecto aplicado: Hemorragia. Su próximo movimiento voluntario en su próximo turno causa 1 de daño, incluso Astral. No se acumula.';
    const hits = [];
    for (const equipped of [true, false]) {
      let game = createGame('hotseat', seededRng(1));
      game.phase = 'combat'; game.active = 0;
      game.players[0].turns = 2; game.players[1].turns = 2;
      const attacker = makeUnit({ id: 'C01', uid: 'a' }, 0, 12, 0);
      const target = makeUnit({ id: 'C01', uid: 'b' }, 1, 6, 0);
      const ally = makeUnit({ id: 'C01', uid: 'c' }, 1, 7, 0);
      if (equipped) target.equipment = { id: 'E07', uid: 'manta' };
      game.units = [attacker, target, ally];
      assert.ok(legalActions(game).some(action => action.type === 'attack' && action.unit === 'a' && action.target === 'b' && action.attackType === 'physical'));
      game = applyAction(game, strike, () => 0.6);
      assert.equal(game.pending?.kind, 'effect');
      assert.ok(legalActions(game).some(action => action.type === 'effect' && action.effect === 'bleed'));
      hits.push({ roll: game.lastRoll?.values, damage: game.units.find(unit => unit.card.uid === 'b')?.damage, pending: game.pending });
      game = probe.effectProbe(game);
      assert.equal(game.units.find(unit => unit.card.uid === 'b')?.bleedOn, equipped ? undefined : 3);
      const notices = [...app.innerHTML.matchAll(/<p class="effect-notice" role="status">([^<]*)<\/p>/g)];
      assert.equal(notices.length, 1);
      assert.equal(notices[0][1], equipped ? blocked : applied);
      assert.notEqual(notices[0][1], equipped ? applied : blocked);
    }
    assert.deepEqual(hits[0], hits[1]);
    assert.deepEqual(hits[0].roll, [4]);
  } finally {
    cleanup?.();
    hooks.deregister();
    if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument);
    else Reflect.deleteProperty(globalThis, 'document');
  }
});
