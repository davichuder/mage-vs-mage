import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PLAYABLE_CARD_BY_ID as CARDS, type CardId } from './cards.ts';
import { applyAction, createGame, equippedItems, legalActions, makeUnit } from './engine.ts';
import { commitTransition } from './spectator.ts';
import { createMatchStats, trackTransition } from './statistics.ts';

let rolls = 0;
const rng = () => rolls++ % 2 ? 0 : 0.9;
const noRng = () => assert.fail('A board exchange should not roll');
const card = (uid: string, id: CardId) => ({ uid, id });
function position(id: CardId, active: 0 | 1) {
  const game = createGame('hotseat', rng, undefined, [id]);
  game.phase = 'deploy';
  game.active = active;
  for (const player of game.players) Object.assign(player, { hand: [], grave: [], matter: 20, focus: 20 });
  game.players[active].hand.push(card('spell', id));
  return game;
}

for (const id of ['S22', 'S31', 'S32'] as const) {
  test(`${id} moves exact cards without applying or recording a death`, () => {
    for (const caster of [0, 1] as const) {
      const game = position(id, caster);
      const receiver = id === 'S31' ? caster === 0 ? 1 : 0 : caster;
      const outgoing = makeUnit(card('field', 'H01'), receiver, 7, 0);
      const gear = [card('ouroboros', 'E21'), card('kamikaze', 'E34')];
      [outgoing.equipment] = gear;
      outgoing.extraEquipment = gear.slice(1);
      game.units.push(outgoing, makeUnit(card('wrong-side', 'C02'), receiver === 0 ? 1 : 0, 13, 0));
      const replacement = card('replacement', 'C02');
      game.players[caster].grave.push(card('duplicate', 'C02'), replacement, card('wrong-kind', 'M03'));
      game.players[1 - caster].grave.push(card('rival-grave', 'C02'));
      const before = structuredClone(game);
      const action = legalActions(game).find(a => a.card === 'spell' && a.target === 'field' && a.choice === (id === 'S22' ? 'replacement' : undefined))!;
      assert.ok(action);
      assert.throws(() => applyAction(game, { ...action, target: 'wrong-side' }, noRng), /Acción no disponible/);
      if (id === 'S22') for (const choice of ['field', 'rival-grave', 'wrong-kind']) {
        assert.throws(() => applyAction(game, { ...action, choice }, noRng), /Acción no disponible/);
      }
      const stats = createMatchStats(game);
      const next = commitTransition(game, action, stats, noRng);
      const simulated = createMatchStats(game);
      trackTransition(simulated, game, next, action);
      assert.deepEqual(stats.destroyed, [0, 0]);
      assert.deepEqual(simulated.destroyed, stats.destroyed);
      assert.equal(stats.summoned[caster], id === 'S22' ? 1 : 0);
      assert.equal(next.players[caster].matter, 20 - CARDS[id].matter);
      assert.equal(next.players[caster].focus, 20 - CARDS[id].focus);
      assert.deepEqual(next.units.find(u => u.card.uid === 'wrong-side'), game.units[1]);
      assert.equal(next.pending, undefined);
      assert.deepEqual(next.reincarnations, []);
      if (id === 'S22') {
        assert.deepEqual(next.units[0], makeUnit(replacement, caster, 7, game.players[caster].turns));
        assert.deepEqual(next.players[caster].grave.map(c => c.uid), ['duplicate', 'wrong-kind', 'field', 'ouroboros', 'kamikaze', 'spell']);
      } else {
        assert.equal(next.units.length, 1);
        assert.deepEqual(next.players[receiver].hand, [outgoing.card, ...gear]);
        assert.equal(next.players[caster].grave.at(-1)?.uid, 'spell');
      }
      assert.deepEqual(game, before);
    }
  });
}

test('S33 swaps positions and owners, retaining gear, actions and relative status durations', () => {
  const game = position('S33', 0);
  game.players[0].turns = 4;
  game.players[1].turns = 2;
  const ally = Object.assign(makeUnit(card('ally', 'C02'), 0, 7, 4), {
    moved: true, damage: 1, bleedOn: 5, stunUntil: 5, weakenUntil: { base: 5 },
    printed: { guard: 5, 'purifying-flame': 2, doomed: 5 }, equipment: card('heart', 'E29'), tarascaRes: 2,
  });
  const foe = Object.assign(makeUnit(card('foe', 'C02'), 1, 13, 1), { attacked: true });
  game.units.push(ally, foe);
  const action = legalActions(game).find(a => a.card === 'spell' && a.target === 'foe' && a.unit === 'ally')!;
  assert.ok(action);
  assert.throws(() => applyAction(game, { ...action, unit: 'foe' }, noRng), /Acción no disponible/);
  const stats = createMatchStats(game);
  const next = commitTransition(game, action, stats, noRng);
  assert.deepEqual(next.units, [
    { ...ally, owner: 1, cell: 13, bornOn: 2, bleedOn: 3, stunUntil: 3, weakenUntil: { base: 3 }, printed: { guard: 3, 'purifying-flame': 2, doomed: 3 } },
    { ...foe, owner: 0, cell: 7, bornOn: 3 },
  ]);
  assert.deepEqual(equippedItems(next.units[0]), [ally.equipment]);
  assert.deepEqual([stats.summoned, stats.destroyed], [[0, 0], [0, 0]]);

  let advanced = next;
  for (let i = 0; i < 5; i++) advanced = applyAction(advanced, { type: 'end' }, noRng);
  advanced = applyAction(advanced, { type: 'recharge', choice: 'both' }, noRng);
  for (let i = 0; i < 3; i++) advanced = applyAction(advanced, { type: 'end' }, noRng);
  assert.equal(advanced.phase, 'combat');
  assert.deepEqual(advanced.units[0].weakenUntil, { base: 3 });
  advanced = applyAction(advanced, { type: 'end' }, noRng);
  assert.equal(advanced.units[0].weakenUntil, undefined);
  assert.equal(advanced.units[0].bleedOn, undefined);
});
