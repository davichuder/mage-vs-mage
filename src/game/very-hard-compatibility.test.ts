import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, other } from './engine.ts';
import { chooseBotAction, mediumObservation } from './bots.ts';
import { chooseVeryHardAction } from './bots/very-hard.ts';

test('existing Easy decision remains available', () => {
  let n = 0;
  const game = createGame('bot', () => (++n % 7) / 7);
  assert.ok(chooseBotAction(game, 'easy', () => 0));
});

test('Very Hard decisions ignore hidden cards, history and unknown nested fields', () => {
  for (const owner of [0, 1] as const) for (const reacting of [false, true]) {
    let n = 0;
    const game = createGame('bot', () => (++n % 7) / 7);
    game.active = reacting ? other(owner) : owner;
    game.phase = 'deploy'; game.players[owner].matter = 2; game.players[owner].focus = 2;
    if (reacting) game.pending = { kind: 'reincarnate', owner, card: { uid: 'pending', id: 'H01' } };
    const altered = structuredClone(game);
    altered.players[other(owner)].hand.forEach(card => { card.id = 'H03'; card.uid = 'hidden'; });
    altered.players.forEach(player => { player.deck.reverse(); Object.assign(player, { privateField: 'hidden' }); });
    altered.log = [{ text: 'hidden history' }];
    const view = mediumObservation(game);
    assert.deepEqual(view, mediumObservation(altered));
    const before = JSON.stringify(game);
    const freeze = (value: unknown): void => {
      if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); }
    };
    freeze(view);
    for (const sample of [0, 0.5, 0.999]) {
      let calls = 0;
      const selected = chooseVeryHardAction(view, () => { calls++; return sample; });
      assert.ok(calls >= 1 && calls <= 2);
      assert.deepEqual(selected, chooseBotAction(game, 'very-hard', () => sample));
      assert.deepEqual(selected, chooseBotAction(altered, 'very-hard', () => sample));
    }
    assert.equal(JSON.stringify(game), before);
  }
});

test('Very Hard rejects invalid randomness without mutating the game', () => {
  let n = 0;
  const game = createGame('bot', () => (++n % 7) / 7);
  const before = JSON.stringify(game);
  for (const value of [-1, 1, NaN, Infinity]) {
    assert.throws(() => chooseBotAction(game, 'very-hard', () => value), /Invalid random source/);
    assert.equal(JSON.stringify(game), before);
  }
});
