import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyAction, createGame, legalActions, makeUnit } from './engine.ts';
import { createMatchStats, describe, matchSnapshot, trackTransition } from './statistics.ts';

test('distribution reports all requested measures without mutating observations', () => {
  const values = [9, 1, 5, 3, 7];
  assert.deepEqual(describe(values), { count: 5, min: 1, max: 9, mean: 5, median: 5,
    std: Math.sqrt(8), q1: 3, q3: 7, iqr: 4 });
  assert.deepEqual(values, [9, 1, 5, 3, 7]);
  assert.deepEqual(describe([2, 4]), { count: 2, min: 2, max: 4, mean: 3, median: 3,
    std: 1, q1: 2.5, q3: 3.5, iqr: 1 });
  assert.equal(describe([8]).std, 0);
  assert.equal(describe([8]).iqr, 0);
  assert.equal(describe([]).count, 0);
  assert.equal(describe([]).mean, null);
  assert.throws(() => describe([NaN]), /finite/);
});

test('shared collector counts real summons, destruction and actions, not text logs or cards discarded', () => {
  let game = createGame('hotseat');
  game.active = 0; game.phase = 'deploy';
  game.players[0].matter = 10; game.players[0].focus = 10;
  game.players[0].hand = [{ id: 'C01', uid: 'creature' }];
  const stats = createMatchStats(game);
  const original = structuredClone(game);
  const action = legalActions(game).find(a => a.type === 'play')!;
  const deployed = applyAction(game, action);
  trackTransition(stats, game, deployed);
  assert.deepEqual(game, original);
  assert.deepEqual(stats.summoned, [1, 0]);
  assert.deepEqual(stats.destroyed, [0, 0]);
  game = deployed;
  game.active = 1; game.phase = 'combat';
  game.units[0].damage = 4;
  game.units.push(makeUnit({ id: 'C01', uid: 'attacker' }, 1, 12, 0));
  game.players[1].turns = 1;
  const attack = legalActions(game).find(a => a.type === 'attack' && a.target === 'creature')!;
  assert.ok(attack);
  const destroyed = applyAction(game, attack, () => 0);
  trackTransition(stats, game, destroyed);
  assert.deepEqual(stats.destroyed, [1, 0]);
  assert.deepEqual(stats.summoned, [1, 0]);
  assert.equal(stats.actions, 2);
  const snapshot = matchSnapshot(destroyed, stats);
  assert.equal(snapshot.first, original.active);
  assert.equal(snapshot.players[0].destroyed, 1);
  assert.equal(snapshot.players[0].summoned, 1);
  assert.equal(snapshot.players[0].health, destroyed.players[0].health);
  assert.equal(snapshot.turns, destroyed.turn);
  snapshot.players[0].summoned = 100;
  assert.equal(stats.summoned[0], 1);
});

test('ordinary engine transitions stay identical when observed by the collector', () => {
  const game = createGame('bot');
  const action = legalActions(game)[0];
  const before = structuredClone(game);
  const stats = createMatchStats(game);
  const expected = applyAction(game, action, () => 0.25);
  const observed = applyAction(game, action, () => 0.25);
  trackTransition(stats, game, observed);
  assert.deepEqual(observed, expected);
  assert.deepEqual(game, before);
  assert.equal(stats.actions, 1);
  assert.deepEqual(stats.summoned, [0, 0]);
});

test('committed actions count card plays, scraps and cleanup discards without conflating effects', () => {
  let game = createGame('hotseat');
  game.active = 0;
  game.phase = 'deploy';
  game.players[0].hand = [{ id: 'C04', uid: 'spell' }, { id: 'C01', uid: 'creature' }, { id: 'H02', uid: 'equipment' }];
  game.players[0].matter = 20; game.players[0].focus = 20; game.players[0].health = 10;
  game.units = [makeUnit({ id: 'C02', uid: 'carrier' }, 0, 6, 0)];
  const stats = createMatchStats(game);
  const play = (uid: string) => {
    const action = legalActions(game).find(a => a.type === 'play' && a.card === uid)!;
    assert.ok(action);
    const next = applyAction(game, action, () => 0.25);
    trackTransition(stats, game, next, action); game = next;
  };
  play('spell'); play('creature'); play('equipment');
  game.phase = 'scrap'; game.players[0].scrapped = false;
  game.players[0].grave.push({ id: 'C01', uid: 'scrap' });
  const scrap = legalActions(game).find(a => a.type === 'scrap')!;
  const scrapped = applyAction(game, scrap); trackTransition(stats, game, scrapped, scrap); game = scrapped;
  game.phase = 'discard'; game.players[0].hand = Array.from({ length: 8 }, (_, i) => ({ id: 'C01', uid: `discard-${i}` }));
  const discard = legalActions(game).find(a => a.type === 'discard')!;
  const discarded = applyAction(game, discard); trackTransition(stats, game, discarded, discard);
  const observed = matchSnapshot(discarded, stats).players[0].cardActions!;
  assert.deepEqual(observed, { spells: 1, equipment: 1, scraps: 1, discards: 1, plays: { C04: 1, C01: 1, H02: 1 } });
  assert.equal(stats.summoned[0], 1);
  const missing = createMatchStats(game);
  trackTransition(missing, game, discarded);
  assert.equal(matchSnapshot(discarded, missing).players[0].cardActions, undefined);
});

test('destruction and reincarnation do not count as plays; replay counts again', () => {
  let game = createGame('hotseat');
  game.active = 0; game.phase = 'deploy'; game.units = [];
  game.players[0].matter = 20; game.players[0].focus = 20;
  game.players[0].hand = [{ id: 'H01', uid: 'returning' }];
  const stats = createMatchStats(game);
  const action = legalActions(game).find(item => item.type === 'play' && item.card === 'returning')!;
  const played = applyAction(game, action); trackTransition(stats, game, played, action);
  const destroyed = structuredClone(played);
  destroyed.units = []; destroyed.pending = { kind: 'reincarnate', owner: 0, card: { id: 'H01', uid: 'returning' } };
  trackTransition(stats, played, destroyed, { type: 'attack' });
  const reincarnated = applyAction(destroyed, { type: 'reincarnate', choice: 'yes' }, () => 0);
  trackTransition(stats, destroyed, reincarnated, { type: 'reincarnate', choice: 'yes' });
  game = reincarnated;
  game.phase = 'deploy'; game.players[0].hand.push({ id: 'H01', uid: 'returning' });
  const replay = legalActions(game).find(item => item.type === 'play' && item.card === 'returning')!;
  const replayed = applyAction(game, replay); trackTransition(stats, game, replayed, replay);
  const player = matchSnapshot(replayed, stats).players[0];
  assert.equal(player.cardActions!.plays.H01, 2);
  assert.equal(player.summoned, 2);
  assert.equal(player.destroyed, 1);
  assert.equal(player.cardActions!.equipment, 0);
});
