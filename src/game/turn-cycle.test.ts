import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyAction, createGame, legalActions } from './engine.ts';

test('recharge leads to scrap before deployment and scrap grants matter once', () => {
  let game = createGame('hotseat');
  const owner = game.active;
  game.players[owner].grave = [{ uid: 'scrap-body', id: 'C01' }];
  game = applyAction(game, { type: 'recharge', choice: 'focus' });
  assert.equal(game.phase, 'scrap');
  game = applyAction(game, { type: 'scrap', card: 'scrap-body' });
  assert.equal(game.players[owner].matter, 1);
  assert.equal(game.players[owner].exile.at(-1)?.uid, 'scrap-body');
  assert.equal(legalActions(game).some(action => action.type === 'scrap'), false);
  game = applyAction(game, { type: 'end' });
  assert.equal(game.phase, 'deploy');
});

test('cleanup retains control through mandatory discard until explicit end', () => {
  let game = createGame('hotseat');
  const owner = game.active;
  const turn = game.turn;
  game.phase = 'combat';
  game.players[owner].hand.push(...game.players[owner].deck.splice(0, 2));
  assert.equal(game.players[owner].hand.length, 8);
  game = applyAction(game, { type: 'end' });
  assert.equal(game.phase, 'discard');
  assert.equal(game.active, owner);
  assert.equal(legalActions(game).some(action => action.type === 'end'), false);
  game = applyAction(game, legalActions(game)[0]);
  assert.equal(game.phase, 'discard');
  assert.equal(game.active, owner);
  assert.equal(game.turn, turn);
  assert.deepEqual(legalActions(game), [{ type: 'end' }]);
  game = applyAction(game, { type: 'end' });
  assert.equal(game.phase, 'end-turn');
  assert.equal(game.active, owner);
  assert.equal(game.turn, turn);
  assert.deepEqual(legalActions(game), [{ type: 'end' }]);
  game = applyAction(game, { type: 'end' });
  assert.notEqual(game.active, owner);
  assert.equal(game.turn, turn + 1);
});

test('cleanup without a discard advances to a distinct final phase before the next draw', () => {
  let game = createGame('hotseat');
  const owner = game.active, other = owner === 0 ? 1 : 0;
  const turn = game.turn, hand = game.players[other].hand.length;
  game.phase = 'combat';
  game.players[owner].matter = 8;
  game = applyAction(game, { type: 'end' });
  assert.equal(game.phase, 'discard');
  assert.equal(game.players[owner].matter, 5);
  game = applyAction(game, { type: 'end' });
  assert.equal(game.phase, 'end-turn');
  assert.equal(game.active, owner);
  assert.equal(game.turn, turn);
  assert.equal(game.players[other].hand.length, hand);
  game = applyAction(game, { type: 'end' });
  assert.equal(game.active, other);
  assert.equal(game.turn, turn + 1);
  assert.equal(game.players[other].hand.length, hand + 1);
});
