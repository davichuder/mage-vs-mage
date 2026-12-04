import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyAction, createGame, legalActions, makeUnit, decisionOwner } from './engine.ts';
import type { Game } from './engine.ts';
import * as session from './session.ts';
import { CARDS } from './cards.ts';
import { pieceGlyph } from './pieces.ts';

function fixture(phase: Game['phase']): Game {
  let seed = 14;
  const game = createGame('bot', () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296));
  game.active = 0; game.phase = phase; game.turn = 3; game.units = []; game.pending = undefined;
  for (const p of game.players) { p.hand = []; p.grave = []; p.deck = []; p.turns = 2; p.matter = 10; p.focus = 10; }
  return game;
}

function sequence(...values: number[]) {
  return () => { assert.ok(values.length, 'Unexpected random call'); return values.shift()!; };
}

test('bot chooses a playable card bucket without mutating its input', () => {
  const game = fixture('deploy');
  game.players[0].hand = [{ id: 'C01', uid: 'guardian' }, { id: 'C02', uid: 'lancer' }];
  const before = JSON.stringify(game);
  const action = session.chooseRandomAction(game, sequence(0.9, 0))!;
  assert.equal(action.type, 'play'); assert.equal(action.card, 'lancer');
  const next = applyAction(game, action);
  assert.equal(session.chooseRandomAction(next, () => 0)!.type, 'end');
  assert.equal(JSON.stringify(game), before);
});

test('bot recalculates options after moves, attacks and reactions', () => {
  for (const phase of ['move', 'combat'] as const) {
    const game = fixture(phase);
    game.units = [makeUnit({ id: 'M01', uid: 'first' }, 0, 6, 0), makeUnit({ id: 'M02', uid: 'second' }, 0, 7, 0)];
    const action = session.chooseRandomAction(game, () => 0.99)!;
    assert.equal(action.type, phase === 'move' ? 'move' : 'attack');
    const next = applyAction(game, action, () => 0);
    const reacting: Game = { ...next, pending: { kind: 'reincarnate', owner: 1, card: { id: 'H01', uid: 'reaction' } } };
    assert.equal(session.chooseRandomAction(reacting, () => 0)!.type, 'reincarnate');
    assert.equal(session.chooseRandomAction(next, () => 0)!.type, 'end');
    const after = applyAction(next, { type: 'end' });
    assert.ok(session.chooseRandomAction(after, () => 0.9));
  }
});

test('single opportunity is selected automatically but still rolls, damages and completes or cancels the move', () => {
  for (const roll of [0, 0.5, 0.99]) {
    const game = fixture('move');
    const mover = makeUnit({ id: 'C03', uid: 'mover' }, 0, 6, 0); mover.damage = 1;
    const defender = makeUnit({ id: 'C01', uid: 'guard' }, 1, 12, 0);
    game.units = [mover, defender];
    const moving = applyAction(game, legalActions(game).find(a => a.type === 'move' && a.cell === 7)!);
    const automatic = session.automaticAction(moving)!;
    assert.deepEqual(automatic, { type: 'opportunity', unit: 'guard' });
    const resolved = applyAction(moving, automatic, () => roll);
    assert.equal(resolved.pending, undefined); assert.equal(decisionOwner(resolved), 0);
    assert.deepEqual(resolved.lastRoll?.values, [Math.floor(roll * 6) + 1]);
    assert.deepEqual(resolved.lastRoll?.owners, [1]);
    assert.equal(resolved.units.some(u => u.card.uid === 'mover'), roll < 1 / 3);
    if (roll < 1 / 3) assert.equal(resolved.units[0].cell, 7);
    assert.equal(resolved.units.find(u => u.card.uid === 'guard')!.attacked, false);
  }
});

test('multiple opportunity choices remain manual', () => {
  const game = fixture('move');
  game.units = [makeUnit({ id: 'C03', uid: 'mover' }, 0, 7, 0), makeUnit({ id: 'C01', uid: 'a' }, 1, 13, 0), makeUnit({ id: 'C01', uid: 'b' }, 1, 8, 0)];
  const moving = applyAction(game, legalActions(game).find(a => a.type === 'move' && a.cell === 6)!);
  assert.equal(session.automaticAction(moving), undefined);
});

test('empty optional phases advance without skipping recharge, plays, Scrap, discard, effects or victory', () => {
  for (const phase of ['deploy', 'move'] as const) assert.deepEqual(session.automaticAction(fixture(phase)), { type: 'end' });
  assert.equal(session.automaticAction(fixture('recharge')), undefined);
  const game = fixture('deploy'); game.players[0].hand = [{ id: 'C04', uid: 'heal' }];
  assert.equal(session.automaticAction(game), undefined);
  game.players[0].hand = []; game.players[0].grave = [{ id: 'C01', uid: 'scrap' }]; game.phase = 'scrap';
  assert.equal(session.automaticAction(game), undefined);
  game.phase = 'discard'; game.players[0].hand = Array.from({ length: 8 }, (_, i) => ({ id: 'C01', uid: `discard-${i}` }));
  assert.equal(session.automaticAction(game), undefined);
  game.pending = { kind: 'effect', owner: 0, target: 'mage-1', attackType: 'mental' };
  assert.equal(session.automaticAction(game), undefined);
  game.pending = undefined; game.phase = 'finished'; game.winner = 0;
  assert.equal(session.automaticAction(game), undefined);
});

test('empty combat advances for both humans and bot, then enters cleanup', () => {
  for (const mode of ['bot', 'hotseat'] as const) {
    for (const active of [0, 1] as const) {
      const game = fixture('combat'); game.mode = mode; game.active = active;
      const before = JSON.stringify(game);
      const automatic = session.automaticAction(game);
      assert.deepEqual(automatic, { type: 'end' });
      assert.equal(JSON.stringify(game), before);
      assert.ok(legalActions(game).some(a => a.type === 'end'), 'Manual finish remains legal');
      assert.equal(applyAction(game, { type: 'end' }).active, active);
    }
  }
});

test('custom names and both initiative rounds identify every die and the starting player', () => {
  let calls = 0;
  const rolls = sequence(0.4, 0.4, 0.99, 0);
  const game = createGame('hotseat', () => ++calls <= 58 ? 0.2 : rolls(), ['Ada', 'Lin']);
  assert.deepEqual(game.players.map(p => p.name), ['Ada', 'Lin']);
  assert.equal(game.active, 0);
  assert.deepEqual(game.rolls?.map(r => r.values), [[3, 3], [6, 1]]);
  assert.deepEqual(game.rolls?.map(r => r.owners), [[0, 1], [0, 1]]);
  assert.match(game.log.map(e => e.text).join('\n'), /Ada.*comienza/);
});

test('every named card has its own local vector piece while retaining its family identity', () => {
  const pieces = Object.values(CARDS).map(card => pieceGlyph(card));
  assert.equal(new Set(pieces.map(piece => piece.replace(/data-piece="[^"]+"/, ''))).size, 11);
  for (const card of Object.values(CARDS)) {
    assert.match(pieceGlyph(card), new RegExp(`class="piece-icon ${card.family}"`));
    assert.match(pieceGlyph(card), /aria-hidden="true"/);
  }
});
