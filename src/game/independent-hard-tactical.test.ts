import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createGame, makeUnit, legalActions, applyAction, actionKey,
} from './engine.ts';
import { chooseBotAction } from './bots.ts';

test('S2: Hard takes certain linked-spell victories for either owner without reading future dice', () => {
  for (const owner of [0, 1] as const)
    for (const value of [0, 0.49, 0.999]) {
      let seed = 43;
      const rng = () =>
        ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
      const game = createGame('bot', rng);
      game.active = owner;
      game.phase = 'deploy';
      game.players[owner].matter = 2;
      game.players[owner].focus = 2;
      game.players[1 - owner].sanity = 2;
      const take = (side: 0 | 1, id: 'H03' | 'C01') => {
        for (const zone of [
          game.players[side].hand, game.players[side].deck,
        ]) {
          const index = zone.findIndex(card => card.id === id);
          if (index >= 0) return zone.splice(index, 1)[0];
        }
        throw new Error('Fixture card missing');
      };
      const spell = take(owner, 'H03');
      game.players[owner].hand.push(spell);
      const rival = owner === 0 ? 1 : 0;
      game.units.push(makeUnit(
        take(rival, 'C01'), rival, rival === 0 ? 6 : 12, 0,
      ));
      const before = JSON.stringify(game);
      let calls = 0;
      const action = chooseBotAction(game, 'hard', () => {
        calls++;
        return value;
      })!;
      assert.equal(action.type, 'play');
      assert.equal(action.card, spell.uid);
      assert(legalActions(game).some(legal =>
        actionKey(legal) === actionKey(action)));
      assert(calls >= 1 && calls <= 2);
      const result = applyAction(game, action, () => {
        throw new Error('Certain spell consumed dice');
      });
      assert.equal(result.winner, owner);
      assert.equal(result.phase, 'finished');
      assert.equal(result.players[owner].matter, 0);
      assert.equal(result.players[owner].focus, 0);
      assert.equal(JSON.stringify(game), before);
    }
});
