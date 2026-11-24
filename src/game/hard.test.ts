import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyAction, createGame, legalActions, makeUnit, other } from './engine.ts';
import type { Game, Phase } from './engine.ts';
import { BOT_DIFFICULTIES, chooseBotAction, mediumObservation } from './bots.ts';
import { chooseHardAction } from './bots/hard.ts';

function position(phase: Phase): Game {
  const game = createGame('bot');
  game.active = 0; game.phase = phase; game.units = []; game.pending = undefined;
  game.players[0].turns = 3; game.players[1].turns = 3;
  game.players[0].hand = []; game.players[0].matter = 5; game.players[0].focus = 5;
  return game;
}

test('Hard is selectable and takes a guaranteed Mage win instead of passing', () => {
  assert.deepEqual(BOT_DIFFICULTIES.map(level => level.id), ['easy', 'medium', 'hard', 'very-hard']);
  const game = position('combat');
  game.units = [makeUnit({ uid: 'finisher', id: 'M02' }, 0, 6, 0)];
  game.players[1].sanity = 2;
  const before = JSON.stringify(game);
  for (const value of [0, 0.5, 0.999]) {
    let calls = 0;
    const action = chooseBotAction(game, 'hard', () => { calls++; return value; })!;
    assert.equal(action.target, 'mage-1');
    assert.equal(action.attackType, 'mental');
    assert.ok(calls >= 1 && calls <= 2, 'planning must not consume the decision RNG');
    for (const die of [0, 0.5, 0.999]) assert.equal(applyAction(game, action, () => die).winner, 0);
    assert.equal(JSON.stringify(game), before);
  }
});

test('Hard removes a column blocker before its other attacker delivers the win', () => {
  const game = position('combat');
  game.units = [makeUnit({ uid: 'mind', id: 'M01' }, 0, 6, 0),
    makeUnit({ uid: 'lancer', id: 'C02' }, 0, 13, 0),
    makeUnit({ uid: 'blocker', id: 'C01' }, 1, 12, 0),
    makeUnit({ uid: 'tempting', id: 'C03' }, 1, 7, 0)];
  game.units[2].damage = 3; game.units[3].damage = 1;
  game.players[1].sanity = 1;
  for (const value of [0, 0.5, 0.999]) {
    const action = chooseBotAction(game, 'hard', () => value)!;
    assert.equal(action.unit, 'lancer'); assert.equal(action.target, 'blocker');
    const next = applyAction(game, action, () => 0);
    const follow = chooseBotAction(next, 'hard', () => value)!;
    assert.equal(follow.unit, 'mind'); assert.equal(follow.target, 'mage-1');
    assert.equal(applyAction(next, follow, () => 0).winner, 0);
  }
});

test('Hard deploys a blocker against a lethal public equipped response', () => {
  const game = position('deploy');
  game.players[0].health = 1;
  game.players[0].hand = [{ uid: 'guard', id: 'C01' }];
  game.units = [makeUnit({ uid: 'threat', id: 'M02' }, 1, 18, 0)];
  game.units[0].equipment = { uid: 'equipment', id: 'H02' };
  for (const value of [0, 0.5, 0.999]) {
    const action = chooseBotAction(game, 'hard', () => value)!;
    assert.equal(action.card, 'guard'); assert.equal(action.cell, 6);
  }
});

test('Hard retains randomness among equally strong choices and validates its RNG', () => {
  const game = position('recharge');
  game.players[0].matter = 0; game.players[0].focus = 0;
  const choices = [0, 0.5, 0.999].map(value => chooseBotAction(game, 'hard', () => value)?.choice);
  assert.equal(new Set(choices).size, 3);
  for (const value of [-1, 1, NaN, Infinity]) {
    assert.throws(() => chooseBotAction(game, 'hard', () => value), /Invalid random source/);
  }
});

test('Hard uses the detached Medium whitelist, including off-turn ownership, without hidden information', () => {
  const references = (value: unknown): object[] => value && typeof value === 'object'
    ? [value, ...Object.values(value).flatMap(references)] : [];
  for (const owner of [0, 1] as const) for (const reacting of [false, true]) {
    const game = position('deploy'); game.active = reacting ? other(owner) : owner;
    game.players[owner].hand = [{ uid: 'known', id: 'C01' }];
    if (reacting) game.pending = { kind: 'reincarnate', owner, card: { uid: 'returned', id: 'H01' } };
    game.units = [makeUnit({ uid: 'public', id: 'M01' }, owner, 6, 0)];
    const hidden = structuredClone(game);
    hidden.players[other(owner)].hand.forEach(card => { card.id = 'H03'; card.uid = 'secret-hand'; });
    hidden.players.forEach(player => player.deck.forEach(card => { card.id = 'H03'; card.uid = 'secret-deck'; }));
    hidden.log = [{ text: 'secret-log' }]; hidden.rolls = [{ label: 'secret-roll', values: [6] }];
    Object.assign(hidden.units[0].card, { privateField: 'secret-card-field' });
    Object.assign(hidden.players[owner], { privateField: 'secret-player-field' });
    const view = mediumObservation(game);
    assert.equal(view.owner, owner);
    assert.deepEqual(view, mediumObservation(hidden));
    const before = JSON.stringify(view);
    for (const value of [0, 0.5, 0.999]) {
      assert.deepEqual(chooseBotAction(game, 'hard', () => value), chooseBotAction(hidden, 'hard', () => value));
      assert.deepEqual(chooseHardAction(view, () => value), chooseBotAction(game, 'hard', () => value));
    }
    assert.equal(JSON.stringify(view), before);
    const original = new Set(references(game));
    assert.ok(references(view).every(reference => !original.has(reference)));
  }
});

test('seeded Hard games use legal actions, preserve inputs and reach a result', () => {
  for (const seed of [2, 7]) {
    let value = seed;
    const rng = () => (value = (Math.imul(value, 1664525) + 1013904223) >>> 0) / 4294967296;
    let game = createGame('bot', rng);
    for (let steps = 0; game.phase !== 'finished' && steps < 5000; steps++) {
      const before = JSON.stringify(game);
      const action = chooseBotAction(game, 'hard', rng)!;
      assert.ok(legalActions(game).some(candidate => JSON.stringify(candidate) === JSON.stringify(action)));
      const next = applyAction(game, action, rng);
      assert.equal(JSON.stringify(game), before);
      game = next;
    }
    assert.equal(game.phase, 'finished');
    let calls = 0;
    assert.equal(chooseBotAction(game, 'hard', () => { calls++; return 0; }), undefined);
    assert.equal(calls, 0);
  }
});
