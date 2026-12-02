import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CARDS } from './cards.ts';
import { botObservation, chooseBotAction } from './bots.ts';
import { applyAction, createGame, legalActions } from './engine.ts';

let rolls = 0;
const rng = () => rolls++ % 2 ? 0 : 0.9;
const noRng = () => assert.fail('A pact should not roll');

for (const [spell, gift, expected] of [
  ['S43', 'C02', [[20, 18, 19, 20], [19, 18, 21, 20]]],
  ['S44', 'M03', [[19, 20, 20, 19], [19, 18, 20, 21]]],
  ['S45', 'H02', [[20, 18, 20, 19], [19, 19, 19, 20]]],
] as const) {
  test(`${spell} gives the selected original UID and grants either complete reward`, () => {
    for (const owner of [0, 1] as const) {
      const game = createGame('hotseat', rng, undefined, [spell]);
      game.active = owner;
      game.phase = 'deploy';
      const [caster, rival] = [game.players[owner], game.players[1 - owner]];
      const offered = { id: gift, uid: 'gift' };
      Object.assign(caster, { health: 19, sanity: 18, matter: 20, focus: 20, hand: [
        { id: spell, uid: 'pact' }, { id: gift, uid: 'duplicate' }, offered,
      ] });
      rival.hand = [{ id: 'S34', uid: 'wrong-side' }];
      const choices = legalActions(game).filter(action => action.card === 'pact' && action.target === 'gift');
      assert.equal(choices.length, 12);
      const before = structuredClone(game);
      for (const choice of ['0', '1'] as const) {
        const action = choices.find(a => a.choice === choice)!;
        const result = applyAction(game, action, noRng);
        const after = result.players[owner];
        assert.deepEqual([after.health, after.sanity, after.matter, after.focus], expected[Number(choice)]);
        assert.deepEqual(after.hand, [{ id: gift, uid: 'duplicate' }]);
        assert.ok(after.grave.some(c => c.id === spell && c.uid === 'pact'));
        assert.deepEqual(result.players[1 - owner].hand, [...rival.hand, offered]);
        assert.ok(!JSON.stringify(result.log).includes(CARDS[gift].name));
        assert.ok(!JSON.stringify(botObservation(result)).includes('"gift"'));
        for (const invalid of [{ ...action, target: 'pact' }, { ...action, target: 'wrong-side' }, { ...action, choice: '2' }]) {
          assert.throws(() => applyAction(game, invalid, noRng), /Acción no disponible/);
        }
      }
      for (const difficulty of ['medium', 'hard', 'very-hard'] as const) {
        const selected = chooseBotAction(game, difficulty, rng);
        assert.ok(selected && legalActions(game).some(a => JSON.stringify(a) === JSON.stringify(selected)));
      }
      assert.deepEqual(game, before);
      caster.hand = [{ id: spell, uid: 'pact' }, { id: spell === 'S44' ? 'C01' : 'C04', uid: 'wrong-kind' }];
      assert.ok(!legalActions(game).some(action => action.card === 'pact'));
    }
  });
}
