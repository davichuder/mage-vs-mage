import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyAction, createGame, equippedItems, legalActions, makeUnit } from './engine.ts';
import type { CardId } from './cards.ts';
import { BOT_DIFFICULTIES, botObservation, chooseBotAction } from './bots.ts';

function setup(id: CardId) {
  let n = 0;
  const game = createGame('hotseat', () => n++ % 2 ? 0 : 0.9, undefined, [id]);
  game.active = 0; game.phase = 'deploy';
  for (const player of game.players) Object.assign(player, { hand: [], deck: [], grave: [], matter: 20, focus: 20 });
  game.players[0].hand = [{ uid: 'cast', id }];
  const ally = makeUnit({ uid: 'ally', id: 'C01' }, 0, 6, 0);
  const enemy = makeUnit({ uid: 'enemy', id: 'C01' }, 1, 12, 0);
  enemy.equipment = { uid: 'enemy-gear', id: 'E01' };
  game.units = [ally, enemy];
  return game;
}

for (const id of ['S13', 'S14', 'S15', 'S24'] as const) test(`${id} selects and moves the exact gear occurrence`, () => {
  const game = setup(id);
  if (id === 'S15') game.units[0].equipment = { uid: 'ally-gear', id: 'E16' };
  if (id === 'S24') game.players[0].grave = [{ uid: 'grave-gear', id: 'E16' }, { uid: 'other-gear', id: 'E16' }];
  const action = legalActions(game).find(a => a.card === 'cast' && a.choice === (id === 'S24' ? 'grave-gear' : 'enemy-gear') && (id !== 'S15' || a.item === 'ally-gear'));
  assert.ok(action);
  const result = applyAction(game, action, () => assert.fail('gear spell consumed RNG'));
  assert.equal(result.players[0].grave.at(-1)?.uid, 'cast');
  if (id === 'S13') assert.equal(result.players[1].grave.at(-1)?.uid, 'enemy-gear');
  else assert.ok(equippedItems(result.units[0]).some(item => item.uid === (id === 'S24' ? 'grave-gear' : 'enemy-gear')));
  if (id === 'S15') assert.equal(equippedItems(result.units[1])[0].uid, 'ally-gear');
  if (id === 'S24') assert.ok(result.players[0].grave.some(item => item.uid === 'other-gear'));
});

test('ordinary equipment still equips the selected allied unit', () => {
  const game = setup('E01');
  const action = legalActions(game).find(a => a.card === 'cast' && a.target === 'ally');
  assert.ok(action);
  const next = applyAction(game, action, () => assert.fail('equip consumed RNG'));
  assert.equal(equippedItems(next.units[0])[0].uid, 'cast');
});

test('forged choices and occupied swap destinations are rejected without payment or RNG', () => {
  for (const id of ['S13', 'S14', 'S15', 'S24'] as const) {
    const game = setup(id);
    game.units[0].equipment = { uid: 'ally-gear', id: 'E16' };
    game.players[0].grave = [{ uid: 'grave-gear', id: 'E16' }];
    const before = structuredClone(game);
    const fake = { type: 'play' as const, card: 'cast', source: 0, target: 'enemy', unit: 'ally', choice: 'forged', item: 'ally-gear' };
    assert.throws(() => applyAction(game, fake, () => assert.fail('rejection consumed RNG')), { message: 'Acción no disponible en este momento.' });
    assert.deepEqual(game, before);
    if (id === 'S15') {
      game.units[1].extraEquipment = [{ uid: 'enemy-mind', id: 'E16' }];
      assert.ok(!legalActions(game).some(a => a.card === 'cast' && a.choice === 'enemy-gear' && a.item === 'ally-gear'));
    }
    if (id === 'S24') assert.ok(!legalActions(game).some(a => a.card === 'cast' && a.choice === 'grave-gear' && a.target === 'ally'));
  }
});

test('endurance loss settles after a complete swap and uses death recovery', () => {
  const game = setup('S15');
  game.units[0].equipment = { uid: 'core', id: 'E09' };
  game.units[0].damage = 5;
  game.units[1].equipment = { uid: 'enemy-core', id: 'E09' };
  game.units[1].damage = 5;
  const action = legalActions(game).find(a => a.card === 'cast' && a.choice === 'enemy-core' && a.item === 'core')!;
  const result = applyAction(game, action, () => assert.fail('swap consumed RNG'));
  assert.equal(result.units.length, 2);
  assert.equal(result.units[0].equipment?.uid, 'enemy-core');
  assert.equal(result.units[1].equipment?.uid, 'core');

  const disarm = setup('S13');
  disarm.units[1].equipment = { uid: 'heart', id: 'E29' };
  disarm.units[1].extraEquipment = [{ uid: 'ouro', id: 'E21' }];
  disarm.units[1].tarascaRes = 2; disarm.units[1].damage = 5;
  const lethal = legalActions(disarm).find(a => a.card === 'cast' && a.choice === 'heart')!;
  const fallen = applyAction(disarm, lethal, () => assert.fail('disarm consumed RNG'));
  assert.equal(fallen.players[1].grave[0].uid, 'heart');
  assert.equal(fallen.pending?.kind, 'recover');
  assert.equal(fallen.units.length, 1);
});

test('all bot projections retain public swap choices without exposing hidden cards', () => {
  const game = setup('S15');
  game.units[0].equipment = { uid: 'ally-gear', id: 'E16' };
  game.players[1].hand = [{ uid: 'private', id: 'C01' }];
  const observed = botObservation(game);
  assert.ok(observed.actions.some(a => a.item === 'ally-gear'));
  assert.ok(!JSON.stringify(observed).includes('private'));
  for (const difficulty of BOT_DIFFICULTIES) {
    const action = chooseBotAction(game, difficulty.id, () => 0.5);
    assert.ok(legalActions(game).some(candidate => JSON.stringify(candidate) === JSON.stringify(action)), difficulty.id);
  }
});

test('lethal Arsenal Swap includes the received gear in Ouroboros', () => {
  const game = setup('S15');
  game.units[0].equipment = { uid: 'out', id: 'E02' };
  game.units[1].equipment = { uid: 'core', id: 'E09' };
  game.units[1].extraEquipment = [{ uid: 'skin', id: 'E21' }, { uid: 'hybrid', id: 'E31' }];
  game.units[1].damage = 5;
  const swap = legalActions(game).find(a => a.card === 'cast' && a.choice === 'core' && a.item === 'out');
  assert.ok(swap);
  let next = applyAction(game, swap, () => assert.fail('swap consumed RNG'));
  assert.equal(next.units[0].equipment?.uid, 'core');
  assert.equal(next.pending?.kind, 'recover');
  if (next.pending?.kind !== 'recover') assert.fail('missing recovery');
  assert.deepEqual(next.pending.cards.map(card => card.uid), ['enemy', 'skin', 'hybrid', 'out']);
  next = applyAction(next, { type: 'recover', card: 'skin' }, () => assert.fail('recovery consumed RNG'));
  assert.deepEqual(next.players[1].grave.map(card => card.uid), ['enemy', 'out']);
  next = applyAction(next, { type: 'reincarnate', choice: 'yes' }, () => 0);
  assert.equal(next.players[1].deck[0].uid, 'hybrid');
});
