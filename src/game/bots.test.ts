import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, decisionOwner, legalActions } from './engine.ts';
import { BOT_DIFFICULTIES, botObservation, chooseBotAction, mediumObservation } from './bots.ts';
import { chooseHardAction } from './bots/hard.ts';
import { chooseVeryHardAction } from './bots/very-hard.ts';
import { chooseRandomAction } from './session.ts';
import { chooseEasyAction } from './bots/easy.ts';
import type { BotDifficulty } from './bots.ts';

test('only implemented difficulties are available and Very Easy preserves legacy choices', () => {
  assert.deepEqual(BOT_DIFFICULTIES.map(level => level.id), ['easy', 'easy-guided', 'medium', 'hard', 'very-hard']);
  const game = createGame('bot');
  for (const phase of ['recharge', 'scrap', 'deploy', 'move', 'combat', 'discard', 'finished'] as const) {
    game.phase = phase;
    for (const value of [0, 0.2, 0.5, 0.99]) {
      assert.deepEqual(chooseBotAction(game, 'easy', () => value), chooseRandomAction(game, () => value));
    }
  }
});

test('automatic cleanup consumes no bot randomness and final decision preserves discard policy', () => {
  const game = createGame('bot');
  game.phase = 'discard';
  const final = structuredClone(game);
  final.phase = 'end-turn';
  for (const { id } of BOT_DIFFICULTIES) {
    let automaticCalls = 0, finalCalls = 0, legacyCalls = 0;
    assert.deepEqual(chooseBotAction(game, id, () => { automaticCalls++; return 0.5; }), { type: 'end' });
    assert.equal(automaticCalls, 0, id);
    assert.deepEqual(chooseBotAction(final, id, () => { finalCalls++; return 0.5; }), { type: 'end' });
    // The old discard decision is the equivalent Hard strategy for Very Hard.
    if (id === 'hard' || id === 'very-hard') {
      chooseHardAction(mediumObservation(game), () => { legacyCalls++; return 0.5; });
      assert.equal(finalCalls, legacyCalls, id);
    } else {
      assert.equal(finalCalls, id === 'easy-guided' ? 2 : 1, id);
    }
  }
});

test('direct Very Hard handles automatic cleanup and preserves final decision policy', () => {
  const game = createGame('bot');
  game.phase = 'discard';
  let calls = 0;
  assert.deepEqual(chooseVeryHardAction(mediumObservation(game), () => { calls++; return 0.5; }), { type: 'end' });
  assert.equal(calls, 0);
  game.phase = 'end-turn';
  let direct = 0, legacy = 0;
  const view = mediumObservation(game);
  assert.deepEqual(chooseVeryHardAction(view, () => { direct++; return 0.5; }),
    chooseHardAction({ ...view, phase: 'discard' }, () => { legacy++; return 0.5; }));
  assert.equal(direct, legacy);
});

test('unsupported difficulties reject without changing state or consuming randomness', () => {
  const game = createGame('bot');
  const before = JSON.stringify(game);
  for (const difficulty of ['', 'unknown', 'constructor', '__proto__', null, undefined]) {
    let calls = 0;
    assert.throws(() => chooseBotAction(game, difficulty as BotDifficulty, () => { calls++; return 0; }), {
      message: 'Unsupported bot difficulty',
    });
    assert.equal(calls, 0);
    assert.equal(JSON.stringify(game), before);
  }
});

test('the strategy receives only phase, reaction status and detached legal choices', () => {
  const game = createGame('bot');
  game.active = 1;
  game.phase = 'deploy';
  game.players[1].matter = 5;
  game.players[1].focus = 5;
  game.players[1].hand = [{ uid: 'known-hand', id: 'C01' }];
  game.players[0].hand = [{ uid: 'secret-hand', id: 'H03' }];
  game.players[0].deck = [{ uid: 'secret-enemy-deck', id: 'M01' }];
  game.players[1].deck = [{ uid: 'secret-own-deck', id: 'C02' }];
  game.log.push({ text: 'secret-log-marker' });
  const before = JSON.stringify(game);
  const observation = botObservation(game);
  assert.deepEqual(Object.keys(observation).sort(), ['actions', 'phase', 'reacting']);
  assert.deepEqual(observation.actions, legalActions(game));
  assert.equal(observation.reacting, false);
  for (const marker of ['secret-hand', 'secret-enemy-deck', 'secret-own-deck', 'secret-log-marker']) {
    assert.ok(!JSON.stringify(observation).includes(marker), marker);
  }
  assert.ok(observation.actions.some(action => action.card === 'known-hand'));
  observation.actions[0].type = 'discard';
  assert.equal(JSON.stringify(game), before);
});

test('changing unknown cards cannot change the observation or Easy choice', () => {
  const game = createGame('bot');
  game.active = 1;
  game.phase = 'deploy';
  game.players[1].hand = [{ uid: 'known-hand', id: 'C01' }];
  game.players[1].matter = 5;
  const altered = structuredClone(game);
  altered.players[0].hand = altered.players[0].hand.map((_, i) => ({ uid: `hidden-${i}`, id: 'H03' }));
  altered.players[0].deck.reverse();
  altered.players[1].deck.reverse();
  altered.log.push({ text: 'not available to strategy' });
  assert.deepEqual(botObservation(game), botObservation(altered));
  for (const value of [0, 0.3, 0.7, 0.99]) {
    assert.deepEqual(chooseBotAction(game, 'easy', () => value), chooseBotAction(altered, 'easy', () => value));
  }
});

test('reaction choices belong to the deciding player without exposing pending cards', () => {
  const game = createGame('bot');
  game.active = 0;
  game.phase = 'combat';
  game.pending = { kind: 'reincarnate', owner: 1, card: { uid: 'pending-card', id: 'H01' } };
  assert.equal(decisionOwner(game), 1);
  const observation = botObservation(game);
  assert.equal(observation.reacting, true);
  assert.deepEqual(observation.actions, legalActions(game));
  assert.ok(!JSON.stringify(observation).includes('pending-card'));
  assert.deepEqual(chooseEasyAction(observation, () => 0.5), legalActions(game)[Math.floor(legalActions(game).length / 2)]);
});
