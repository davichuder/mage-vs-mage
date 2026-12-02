import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyAction, createGame, legalActions, makeUnit } from './engine.ts';
import { PLAYABLE_CARD_BY_ID as CARDS } from './cards.ts';
import { createMatchStats, trackTransition } from './statistics.ts';
import { botObservation, chooseBotAction } from './bots.ts';

let roll = 0;
const rng = () => roll++ % 2 ? 0 : 0.9;
const card = (uid: string, id: 'S23' | 'H03' | 'S31' | 'S44' | 'S17' | 'S04' | 'S06' | 'C02') => ({ uid, id });

for (const owner of [0, 1] as const) test(`S23 recasts exact legal spells for seat ${owner}`, () => {
  const game = createGame('hotseat', rng, undefined, ['S23']);
  game.active = owner; game.phase = 'deploy';
  const player = game.players[owner];
  Object.assign(player, { hand: [card('cast', 'S23')], grave: [card('projection', 'H03'), card('withdraw', 'S31'), card('loop', 'S23')], matter: 2, focus: 3 });
  const foe = makeUnit(card('foe', 'C02'), owner === 0 ? 1 : 0, 13, 0);
  game.units = [foe];
  const actions = legalActions(game).filter(a => a.card === 'cast');
  assert.ok(actions.length);
  assert.ok(actions.every(a => a.recast !== 'loop'));
  const action = actions.find(a => a.recast === 'projection' && a.target === 'foe')!;
  assert.ok(action);
  assert.ok(botObservation(game).actions.some(a => a.recast === 'projection' && a.target === 'foe'));
  const before = structuredClone(game);
  assert.throws(() => applyAction(game, { ...action, recast: 'loop' }, rng), /Acción no disponible/);
  assert.deepEqual(game, before);
  const next = applyAction(game, action, rng);
  assert.equal(next.players[owner].matter, 2);
  assert.equal(next.players[owner].focus, 3 - CARDS.S23.focus);
  assert.equal(next.units[0].damage, 2);
  assert.equal(next.players[1 - owner].sanity, game.players[1 - owner].sanity - 2);
  assert.deepEqual(next.players[owner].grave.map(c => c.uid), ['withdraw', 'loop', 'projection', 'cast']);
  const castLog = next.log.slice(game.log.length).map(entry => entry.text);
  assert.equal(castLog.filter(text => text.includes(' juega ')).length, 1);
  assert.ok(castLog.some(text => text.includes(' relanza ')));
  const withdrawal = actions.find(a => a.recast === 'withdraw' && a.target === 'foe')!;
  assert.ok(withdrawal);
  const afterWithdrawal = applyAction(game, withdrawal, rng);
  const stats = createMatchStats(game);
  trackTransition(stats, game, afterWithdrawal, withdrawal);
  assert.deepEqual(stats.destroyed, [0, 0]);
  assert.equal(stats.cardActions[owner].spells, 1);
  assert.deepEqual(stats.cardActions[owner].plays, { S23: 1 });
  for (const difficulty of ['hard', 'very-hard'] as const) {
    const chosen = chooseBotAction(game, difficulty, rng);
    assert.ok(chosen && legalActions(game).some(a => JSON.stringify(a) === JSON.stringify(chosen)));
  }
});

test('recast excludes both occurrences when finding grave recalls and pact gifts', () => {
  const game = createGame('hotseat', rng, undefined, ['S23']);
  game.active = 0; game.phase = 'deploy';
  game.players[1].hand = [];
  Object.assign(game.players[0], { hand: [card('cast', 'S23')], grave: [card('recall', 'S17')], matter: 5, focus: 5 });
  assert.equal(legalActions(game).filter(a => a.card === 'cast').length, 0);
  game.players[0].grave = [card('pact', 'S44')];
  assert.equal(legalActions(game).filter(a => a.card === 'cast').length, 0);
  game.players[0].hand.push(card('gift', 'H03'));
  const pact = legalActions(game).find(a => a.recast === 'pact' && a.target === 'gift')!;
  assert.ok(pact);
  const after = applyAction(game, pact, rng);
  assert.deepEqual(after.players[1].hand.map(c => c.uid), ['gift']);
  assert.deepEqual(after.players[0].grave.map(c => c.uid), ['pact', 'cast']);
  game.players[0].hand = [card('cast', 'S23')];
  game.players[0].grave = [card('recall', 'S17'), card('other', 'H03')];
  const recall = legalActions(game).find(a => a.recast === 'recall' && a.target === 'other')!;
  assert.ok(recall);
  assert.ok(!legalActions(game).some(a => a.recast === 'recall' && a.target === 'recall'));
  assert.equal(applyAction(game, recall, rng).players[0].hand[0].uid, 'other');
});

test('legacy targeted spell remains playable normally', () => {
  const game = createGame('hotseat', rng, undefined, ['H03']);
  game.active = 0; game.phase = 'deploy';
  Object.assign(game.players[0], { hand: [card('legacy', 'H03')], matter: 2, focus: 2 });
  game.units = [makeUnit(card('foe', 'C02'), 1, 13, 0)];
  const action = legalActions(game).find(a => a.card === 'legacy' && a.target === 'foe')!;
  assert.ok(action);
  const next = applyAction(game, action, rng);
  assert.equal(next.units[0].damage, 2);
  assert.equal(next.players[0].matter, 0);
  assert.equal(next.players[0].focus, 0);
});

test('search bots project recasts requiring hidden cards without reading them', () => {
  for (const id of ['S04', 'S06'] as const) {
    const game = createGame('hotseat', rng, undefined, ['S23']);
    game.active = 0; game.phase = 'deploy';
    Object.assign(game.players[0], { hand: [card('cast', 'S23')], grave: [card('recast', id)], deck: [card('hidden-deck', 'C02')], matter: 0, focus: 3 });
    game.players[1].hand = [card('hidden-hand', 'C02')];
    const before = structuredClone(game);
    assert.ok(legalActions(game).some(a => a.recast === 'recast'));
    for (const difficulty of ['hard', 'very-hard'] as const) {
      const chosen = chooseBotAction(game, difficulty, rng);
      assert.ok(chosen && legalActions(game).some(a => JSON.stringify(a) === JSON.stringify(chosen)));
    }
    assert.deepEqual(game, before);
  }
});

test('lethal recast settles both spells before finalizing victory', () => {
  const game = createGame('hotseat', rng, undefined, ['S23']);
  game.active = 0; game.phase = 'deploy';
  Object.assign(game.players[0], { hand: [card('cast', 'S23')], grave: [card('projection', 'H03')], matter: 0, focus: 3 });
  game.players[1].sanity = 2;
  game.units = [makeUnit(card('foe', 'C02'), 1, 13, 0)];
  const action = legalActions(game).find(a => a.recast === 'projection' && a.target === 'foe')!;
  const next = applyAction(game, action, rng);
  assert.equal(next.phase, 'finished');
  assert.equal(next.winner, 0);
  assert.deepEqual(next.players[0].grave.map(c => c.uid), ['projection', 'cast']);
});
