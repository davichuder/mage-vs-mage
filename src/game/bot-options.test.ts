import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyAction, createGame, legalActions, makeUnit } from './engine.ts';
import { chooseRandomAction } from './session.ts';

test('deployment chooses equal buckets for stop and each playable instance', () => {
  const game = createGame('bot');
  game.phase = 'deploy';
  const player = game.players[game.active];
  player.matter = 5;
  player.focus = 5;
  player.hand = [0, 1, 2, 3].map(i => ({ uid: `card-${i}`, id: 'C01' as const }));
  const playable = [...new Set(legalActions(game).filter(action => action.type === 'play').map(action => action.card))];
  assert.equal(playable.length, 4);
  const selected = Array.from({ length: 5 }, (_, i) => chooseRandomAction(game, () => (i + 0.5) / 5));
  assert.equal(selected.filter(action => action?.type === 'end').length, 1);
  assert.deepEqual(new Set(selected.filter(action => action?.type === 'play').map(action => action?.card)), new Set(playable));
});

test('scrap and movement choose uniformly from all current actions', () => {
  const game = createGame('bot');
  game.active = 0;
  game.phase = 'scrap';
  game.players[0].grave = [{ uid: 'a', id: 'C01' }, { uid: 'b', id: 'C02' }];
  for (const phase of ['scrap', 'move'] as const) {
    game.phase = phase;
    if (phase === 'move') game.units = [makeUnit({ uid: 'mover', id: 'C03' }, 0, 6, 0)];
    const actions = legalActions(game);
    assert.ok(actions.length > 2);
    assert.deepEqual(actions.map((_, i) => chooseRandomAction(game, () => (i + 0.5) / actions.length)), actions);
  }
});

test('combat selects targets before attack types', () => {
  const game = createGame('bot');
  game.active = 0; game.phase = 'combat'; game.players[0].turns = 2;
  const attacker = makeUnit({ uid: 'attacker', id: 'M01' }, 0, 6, 0);
  attacker.equipment = { uid: 'equipment', id: 'H02' };
  game.units = [attacker, makeUnit({ uid: 'target', id: 'C01' }, 1, 12, 0)];
  const choices = legalActions(game).filter(action => action.type === 'attack');
  assert.equal(choices.length, 2);
  assert.equal(chooseRandomAction(game, () => 0.25)?.type, 'end');
  let calls = 0;
  assert.equal(chooseRandomAction(game, () => calls++ ? 0.75 : 0.75)?.attackType, choices[1].attackType);
});

test('deployment recalculates affordability and equal buckets after spending', () => {
  let game = createGame('bot');
  game.active = 0; game.phase = 'deploy';
  game.players[0].matter = 2; game.players[0].focus = 0;
  game.players[0].hand = [0, 1, 2, 3].map(i => ({ uid: `card-${i}`, id: 'C04' as const }));
  const first = chooseRandomAction(game, () => 0.3)!;
  assert.equal(first.type, 'play');
  game = applyAction(game, first);
  assert.deepEqual(legalActions(game), [{ type: 'end' }]);
  assert.equal(chooseRandomAction(game, () => 0.9)?.type, 'end');
});

test('reversing the hand changes bucket order but not the width of any card bucket', () => {
  const game = createGame('bot');
  game.phase = 'deploy';
  const player = game.players[game.active];
  player.matter = 2; player.focus = 0;
  player.hand = [0, 1, 2, 3].map(i => ({ uid: `card-${i}`, id: 'C04' as const }));
  const buckets = () => Array.from({ length: 5 }, (_, i) => chooseRandomAction(game, () => (i + 0.5) / 5)?.card ?? 'end');
  const before = buckets();
  player.hand.reverse();
  const after = buckets();
  assert.deepEqual(new Set(before), new Set(after));
  assert.notEqual(before[1], after[1]);
  assert.equal(new Set(before).size, 5);
});

test('deployment card choice does not depend on its number of legal variants', () => {
  const game = createGame('bot');
  game.active = 0; game.phase = 'deploy';
  game.players[0].matter = 5; game.players[0].focus = 5;
  game.players[0].hand = [{ uid: 'creature', id: 'C01' }, { uid: 'psychic', id: 'H01' }];
  const actions = legalActions(game);
  assert.notEqual(actions.filter(a => a.card === 'creature').length, actions.filter(a => a.card === 'psychic').length);
  assert.deepEqual([1, 3, 5].map(i => chooseRandomAction(game, () => i / 6)?.card ?? 'end'), ['end', 'creature', 'psychic']);
});

test('combat pair buckets do not double-weight equipped attack variants', () => {
  const game = createGame('bot');
  game.active = 0; game.phase = 'combat'; game.players[0].turns = 2;
  const equipped = makeUnit({ uid: 'equipped', id: 'M01' }, 0, 6, 0);
  equipped.equipment = { uid: 'equipment', id: 'H02' };
  game.units = [equipped, makeUnit({ uid: 'plain', id: 'M01' }, 0, 7, 0)];
  const chosen = [1, 3, 5].map(i => chooseRandomAction(game, () => i / 6));
  assert.deepEqual(chosen.map(a => a?.unit ?? 'end'), ['end', 'equipped', 'plain']);
});

test('a recalled playable card appears in the next deployment choice', () => {
  let game = createGame('bot');
  game.active = 0; game.phase = 'deploy';
  game.players[0].focus = 4;
  game.players[0].hand = [{ uid: 'recall', id: 'M04' }];
  game.players[0].grave = [{ uid: 'recalled', id: 'M01' }];
  game = applyAction(game, legalActions(game).find(action => action.card === 'recall')!);
  assert.equal(chooseRandomAction(game, () => 0.75)?.card, 'recalled');
});
