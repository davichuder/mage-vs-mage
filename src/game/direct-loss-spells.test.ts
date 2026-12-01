import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyAction, createGame, legalActions, makeUnit, remainingRes } from './engine.ts';
import { PLAYABLE_CARD_BY_ID, type CardId } from './cards.ts';

let n = 0;
const rng = () => n++ % 2 ? 0 : 0.9;

for (const [id, stat, amount] of [
  ['S34', 'health', 2], ['S35', 'sanity', 2], ['S40', 'matter', 2], ['S41', 'focus', 2], ['S42', 'matter', 1],
] as const) {
  test(`${id} reduces enemy ${stat} and floors at zero for both seats`, () => {
    for (const owner of [0, 1] as const) {
      const game = createGame('hotseat', rng, undefined, [id]);
      game.active = owner; game.phase = 'deploy';
      for (const player of game.players) Object.assign(player, { hand: [], matter: 20, focus: 20 });
      game.players[owner].hand = [{ uid: 'spell', id }];
      game.players[1 - owner][stat] = 1;
      if (id === 'S42') game.players[1 - owner].focus = 1;
      const action = legalActions(game).find(a => a.card === 'spell');
      assert.ok(action);
      const result = applyAction(game, action, () => assert.fail('unexpected RNG'));
      assert.equal(result.players[1 - owner][stat], 0);
      if (id === 'S42') assert.equal(result.players[1 - owner].focus, 0);
      assert.ok(result.players[owner].grave.some(c => c.uid === 'spell'));
      assert.equal(result.players[owner].matter, 20 - PLAYABLE_CARD_BY_ID[id].matter);
      assert.equal(result.players[owner].focus, 20 - PLAYABLE_CARD_BY_ID[id].focus);

      game.players[1 - owner][stat] = 10;
      const normal = applyAction(game, action, () => assert.fail('unexpected RNG'));
      assert.equal(normal.players[1 - owner][stat], 10 - amount);
      game.players[1 - owner][stat] = 0;
      if (id === 'S42') game.players[1 - owner].focus = 0;
      const before = structuredClone(game);
      assert.equal(legalActions(game).some(a => a.card === 'spell'), false);
      assert.throws(() => applyAction(game, action, () => assert.fail('unexpected RNG')), { message: 'Acción no disponible en este momento.' });
      assert.deepEqual(game, before);
    }
  });
}

test('S36 damages only an enemy creature', () => {
  const id: CardId = 'S36';
  const game = createGame('hotseat', rng, undefined, [id]);
  game.active = 0; game.phase = 'deploy';
  Object.assign(game.players[0], { hand: [{ uid: 'spell', id }], matter: 20, focus: 20 });
  game.units = [makeUnit({ uid: 'ally', id: 'C01' }, 0, 6, 0), makeUnit({ uid: 'enemy', id: 'C01' }, 1, 12, 0)];
  const actions = legalActions(game).filter(a => a.card === 'spell');
  assert.deepEqual([...new Set(actions.map(a => a.target))], ['enemy']);
  const before = structuredClone(game);
  assert.throws(() => applyAction(game, { ...actions[0], target: 'ally' }, () => assert.fail('unexpected RNG')), { message: 'Acción no disponible en este momento.' });
  assert.throws(() => applyAction(game, { ...actions[0], choice: 'forged' }, () => assert.fail('unexpected RNG')), { message: 'Acción no disponible en este momento.' });
  assert.deepEqual(game, before);
  const result = applyAction(game, actions[0], () => assert.fail('unexpected RNG'));
  assert.equal(result.units.find(u => u.card.uid === 'enemy')?.damage, 2);
});

test('S36 queues recovery for the defeated owner before reincarnation', () => {
  let game = createGame('hotseat', rng, undefined, ['S36']);
  game.active = 0; game.phase = 'deploy';
  Object.assign(game.players[0], { hand: [{ uid: 'spell', id: 'S36' }], matter: 20, focus: 20 });
  Object.assign(game.players[1], { hand: [], matter: 20, focus: 20 });
  const enemy = makeUnit({ uid: 'defeated', id: 'N62' }, 1, 12, 0);
  enemy.equipment = { uid: 'skin', id: 'E21' };
  enemy.damage = remainingRes(enemy) - 2;
  assert.equal(remainingRes(enemy), 2);
  game.units = [enemy];
  const action = legalActions(game).find(a => a.card === 'spell' && a.target === 'defeated');
  assert.ok(action);
  game = applyAction(game, action, () => assert.fail('spell consumed RNG'));
  assert.equal(game.pending?.kind, 'recover');
  assert.equal(game.pending?.owner, 1);
  game = applyAction(game, { type: 'recover', card: 'skin' }, () => assert.fail('recovery consumed RNG'));
  assert.ok(game.players[1].hand.some(card => card.uid === 'skin' && card.id === 'E21'));
  assert.deepEqual(game.pending, { kind: 'reincarnate', owner: 1, card: { uid: 'defeated', id: 'N62' } });
});

test('legacy healing remains playable', () => {
  const game = createGame('hotseat', rng);
  game.active = 0; game.phase = 'deploy';
  Object.assign(game.players[0], { hand: [{ uid: 'heal', id: 'C04' }], matter: 20, health: 10 });
  const action = legalActions(game).find(a => a.card === 'heal');
  assert.ok(action);
  assert.equal(applyAction(game, action, () => 0).players[0].health, 13);
});
