import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { applyAction, createGame, legalActions, makeUnit } from './engine.ts';
import type { Game, Phase, Action } from './engine.ts';
import { automaticAction, chooseRandomAction } from './session.ts';
import { CARDS } from './cards.ts';

const rng = (seed: number) => () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
const hash = (game: Game) => createHash('sha256').update(JSON.stringify(game)).digest('hex');
function fixture(phase: Phase = 'deploy'): Game {
  const game = createGame('hotseat', rng(9));
  game.active = 0; game.phase = phase; game.turn = 5; game.units = []; delete game.pending;
  for (const player of game.players) {
    player.turns = 3; player.hand = []; player.grave = []; player.matter = 5; player.focus = 5;
  }
  return game;
}
function sequence(...values: number[]) {
  return () => { assert.ok(values.length, 'Unexpected random draw'); return values.shift()!; };
}

test('independent playtest: rejected actions preserve SHA256 and consume zero RNG', () => {
  const actions: Action[] = [
    { type: 'play', card: 'missing', cell: 24 }, { type: 'recharge', choice: 'invalid' },
    { type: 'scrap', card: 'missing' }, { type: 'move', unit: 'missing', cell: -1 },
    { type: 'attack', unit: 'missing', target: 'mage-1', attackType: 'physical' },
    { type: 'end', choice: 'ignored' },
  ];
  for (const phase of ['recharge', 'deploy', 'move', 'combat', 'discard', 'finished'] as const) {
    const game = fixture(phase);
    for (const action of actions) {
      const before = hash(game); let calls = 0;
      assert.throws(() => applyAction(game, action, () => { calls++; return 0; }), { message: 'Acción no disponible en este momento.' });
      assert.equal(hash(game), before); assert.equal(calls, 0);
    }
  }
});

test('independent playtest: Scrap, healing and mandatory single choices are never skipped', () => {
  const game = fixture('scrap');
  game.players[0].grave = [{ id: 'C01', uid: 'scrap' }, { id: 'M01', uid: 'mind' }, { id: 'C04', uid: 'spell' }];
  assert.equal(automaticAction(game), undefined);
  const next = applyAction(game, { type: 'scrap', card: 'scrap' });
  assert.equal(next.players[0].matter, 6);
  assert.deepEqual(next.players[0].exile, [{ id: 'C01', uid: 'scrap' }]);
  assert.deepEqual(automaticAction(next), { type: 'end' });
  next.players[0].hand = [{ id: 'C04', uid: 'heal' }];
  assert.equal(automaticAction(applyAction(next, { type: 'end' })), undefined);
  for (const phase of ['recharge', 'end-turn', 'finished'] as const) assert.equal(automaticAction(fixture(phase)), undefined);
  const cleanup = fixture('discard');
  cleanup.players[0].hand = Array.from({ length: 8 }, (_, i) => ({ id: 'C01', uid: `discard-${i}` }));
  assert.equal(automaticAction(cleanup), undefined);
  const effect = fixture('combat');
  effect.pending = { kind: 'effect', owner: 0, target: 'mage-1', attackType: 'mental' };
  effect.players[1].hand = [];
  assert.equal(legalActions(effect).length, 1); assert.equal(automaticAction(effect), undefined);
  effect.pending = { kind: 'reincarnate', owner: 1, card: { id: 'H01', uid: 'hybrid' } };
  effect.players[1].matter = 0;
  assert.equal(automaticAction(effect), undefined);
});

test('independent playtest: options are recalculated after each action', () => {
  for (const phase of ['deploy', 'move', 'combat'] as const) {
    let game = fixture(phase);
    game.players[0].hand = [{ id: 'C01', uid: 'a' }, { id: 'C02', uid: 'b' }, { id: 'C03', uid: 'c' }];
    game.units = phase === 'deploy' ? [] : [
      makeUnit({ id: 'M01', uid: 'a' }, 0, 6, 0), makeUnit({ id: 'M02', uid: 'b' }, 0, 7, 0), makeUnit({ id: 'M01', uid: 'c' }, 0, 8, 0),
    ];
    let action = chooseRandomAction(game, () => 0.99)!;
    game = applyAction(game, action, () => 0.5);
    if (game.pending) {
      assert.equal(game.pending.kind, 'effect');
      action = chooseRandomAction(game, () => 0)!;
      game = applyAction(game, action, () => 0);
    }
    action = chooseRandomAction(game, () => 0)!;
    assert.equal(action.type, 'end');
    assert.ok(chooseRandomAction(applyAction(game, action, () => 0), () => 0.9));
  }
});

test('independent playtest: opportunity miss, lethal equipment, bleeding and multiple options', () => {
  for (const roll of [0, 1 / 6, 2 / 6, 5 / 6]) {
    const game = fixture('move');
    const carrier = makeUnit({ id: 'C03', uid: 'carrier' }, 0, 6, 0);
    carrier.damage = CARDS.C03.res! - 1; carrier.equipment = { id: 'H02', uid: 'equipment' };
    game.units = [carrier, makeUnit({ id: 'C01', uid: 'defender' }, 1, 12, 0)];
    const moving = applyAction(game, legalActions(game).find(a => a.type === 'move' && a.cell === 7)!);
    assert.equal(moving.units[0].cell, 6); assert.equal(moving.pending!.kind, 'opportunity');
    let calls = 0;
    const next = applyAction(moving, automaticAction(moving)!, () => { calls++; return roll; });
    assert.equal(calls, 1); assert.deepEqual(next.lastRoll!.owners, [1]);
    assert.deepEqual(next.lastRoll!.values, [Math.floor(roll * 6) + 1]);
    assert.equal(next.units.some(u => u.card.uid === 'carrier'), roll < 1 / 3);
    if (roll >= 1 / 3) assert.equal(next.pending!.kind, 'reincarnate');
    else assert.equal(next.units.find(u => u.card.uid === 'carrier')!.cell, 7);
    assert.equal(next.units.find(u => u.card.uid === 'defender')!.attacked, false);
  }
  const multiple = fixture('move');
  multiple.units = [makeUnit({ id: 'C03', uid: 'm' }, 0, 7, 0), makeUnit({ id: 'C01', uid: 'd' }, 1, 13, 0), makeUnit({ id: 'C01', uid: 'e' }, 1, 8, 0)];
  assert.equal(automaticAction(applyAction(multiple, legalActions(multiple).find(a => a.type === 'move' && a.cell === 6)!)), undefined);
  const bleeding = fixture('move');
  const mover = makeUnit({ id: 'C03', uid: 'm' }, 0, 6, 0); mover.damage = 1; mover.bleedOn = 3;
  bleeding.units = [mover, makeUnit({ id: 'C01', uid: 'd' }, 1, 12, 0)];
  const pending = applyAction(bleeding, legalActions(bleeding).find(a => a.type === 'move' && a.cell === 7)!);
  assert.equal(applyAction(pending, automaticAction(pending)!, () => 0).units.some(u => u.card.uid === 'm'), false);
});

test('independent playtest: multiple initiative ties retain actors, names and initial draws', () => {
  let calls = 0;
  const rolls = sequence(0.1, 0.1, 0.4, 0.4, 0.99, 0);
  const game = createGame('hotseat', () => ++calls <= 58 ? 0.2 : rolls(), [' Ada <S> ', 'Lin & N']);
  assert.deepEqual(game.rolls!.map(r => r.values), [[1, 1], [3, 3], [6, 1]]);
  assert.deepEqual(game.rolls!.map(r => r.owners), [[0, 1], [0, 1], [0, 1]]);
  assert.deepEqual(game.players.map(p => p.name), ['Ada <S>', 'Lin & N']);
  assert.deepEqual(game.players.map(p => p.hand.length), [6, 5]); assert.equal(game.active, 0);
});
