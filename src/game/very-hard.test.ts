import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyAction, createGame, legalActions, makeUnit } from './engine.ts';
import { mediumObservation } from './bots.ts';
import { chooseVeryHardAction } from './bots/very-hard.ts';
import { chooseHardAction } from './bots/hard.ts';

function take(game: ReturnType<typeof createGame>, owner: 0 | 1, id: string) {
  const player = game.players[owner];
  for (const zone of [player.hand, player.deck]) {
    const index = zone.findIndex(card => card.id === id);
    if (index >= 0) return zone.splice(index, 1)[0];
  }
  throw new Error(`Missing ${id}`);
}

function gameForTest() {
  let n = 0;
  return createGame('bot', () => (++n % 7) / 7);
}

test('deploys Charge, moves it and wins with a physical attack', () => {
  let game = gameForTest();
  const charge = take(game, 0, 'C03');
  const mind = take(game, 0, 'M02');
  game.players[0].deck.push(...game.players[0].hand);
  game.players[0].hand = [charge, mind];
  game.active = 0; game.phase = 'deploy'; game.units = [];
  game.players[0].turns = 3; game.players[0].matter = 3; game.players[0].focus = 3;
  game.players[1].health = 2; game.players[1].sanity = 20;
  let useful = 0;
  for (let i = 0; i < 8 && game.phase !== 'finished'; i++) {
    const action = chooseVeryHardAction(mediumObservation(game), () => 0)!;
    assert.ok(legalActions(game).some(candidate => JSON.stringify(candidate) === JSON.stringify(action)));
    if (action.type === 'play') assert.equal(action.card, charge.uid, JSON.stringify({ action, phase: game.phase, units: game.units }));
    if (action.type !== 'end') useful++;
    game = applyAction(game, action, () => 0);
  }
  assert.equal(game.winner, 0);
  assert.equal(useful, 3);
  assert.equal(game.players[0].matter, 0);
  assert.equal(game.players[0].focus, 3);
});

test('heals against a public enemy that can relocate around a guard', () => {
  const game = gameForTest();
  const guard = take(game, 0, 'C01');
  const heal = take(game, 0, 'C04');
  const enemy = take(game, 1, 'M02');
  const equipment = take(game, 1, 'H02');
  game.players[0].deck.push(...game.players[0].hand);
  game.players[0].hand = [guard, heal];
  game.active = 0; game.phase = 'deploy'; game.units = [makeUnit(enemy, 1, 18, 0)];
  game.units[0].equipment = equipment;
  game.players[0].turns = 3; game.players[1].turns = 3;
  game.players[0].health = 1; game.players[0].matter = 2; game.players[0].focus = 0;
  const action = chooseVeryHardAction(mediumObservation(game), () => 0)!;
  assert.equal(action.card, heal.uid);
  const guardAction = chooseHardAction(mediumObservation(game), () => 0)!;
  assert.equal(guardAction.card, guard.uid);
  let reply = applyAction(game, guardAction, () => 0);
  reply.active = 1; reply.phase = 'move'; reply.players[1].turns++;
  const move = legalActions(reply).find(candidate => candidate.type === 'move' && candidate.cell === 19)!;
  assert.ok(move);
  reply = applyAction(reply, move, () => 0);
  reply = applyAction(reply, { type: 'end' }, () => 0);
  const attack = legalActions(reply).find(candidate => candidate.type === 'attack' && candidate.target === 'mage-0' && candidate.attackType === 'physical')!;
  assert.ok(attack);
  assert.equal(applyAction(reply, attack, () => 0).winner, 1);
});

test('Very Hard retains randomness among equivalent recharge choices', () => {
  const game = gameForTest();
  game.phase = 'recharge'; game.units = [];
  game.players[game.active].hand = [];
  game.players[game.active].matter = 0; game.players[game.active].focus = 0;
  const choices = [0, 0.5, 0.999].map(value => chooseVeryHardAction(mediumObservation(game), () => value)!.choice);
  assert.equal(new Set(choices).size, 3);
});

test('Very Hard returns no action and consumes no randomness for a finished game', () => {
  const game = createGame('bot');
  game.phase = 'finished';
  let calls = 0;
  assert.equal(chooseVeryHardAction(mediumObservation(game), () => { calls++; return 0; }), undefined);
  assert.equal(calls, 0);
});
