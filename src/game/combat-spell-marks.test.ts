import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyAction, attackDamage, createGame, legalActions, makeUnit, movementPaths } from './engine.ts';
import type { CardId } from './cards.ts';
import { BOT_DIFFICULTIES, chooseBotAction, mediumObservation } from './bots.ts';

function setup(id: CardId) {
  let n = 0;
  const game = createGame('hotseat', () => n++ % 2 ? 0 : 0.9, undefined, [id]);
  game.active = 0; game.phase = 'deploy';
  for (const player of game.players) Object.assign(player, { hand: [], deck: [], grave: [], matter: 20, focus: 20, turns: 1 });
  game.players[0].hand = [{ uid: 'cast', id }];
  game.units = [makeUnit({ uid: 'ally', id: 'C02' }, 0, 6, 0), makeUnit({ uid: 'enemy', id: id === 'S38' ? 'M02' : 'C03' }, 1, 12, 0)];
  return game;
}

function cast(id: CardId) {
  const game = setup(id);
  const action = legalActions(game).find(a => a.card === 'cast' && a.target === (id === 'S26' ? 'ally' : 'enemy'));
  assert.ok(action);
  return applyAction(game, action, () => assert.fail('spell consumed RNG'));
}

test('S20 reduces base attack until the victim completes combat', () => {
  let game = cast('S20');
  assert.equal(attackDamage(game.units[1], undefined, 'physical', false).physical, 1);
  for (let i = 0; i < 4; i++) game = applyAction(game, { type: 'end' }, () => assert.fail('turn consumed RNG'));
  assert.equal(game.active, 1);
  game = applyAction(game, { type: 'recharge', choice: 'both' });
  for (let i = 0; i < 3; i++) game = applyAction(game, { type: 'end' });
  assert.equal(game.phase, 'combat');
  assert.equal(attackDamage(game.units[1], undefined, 'physical', false).physical, 1);
  game = applyAction(game, { type: 'end' });
  assert.equal(attackDamage(game.units[1], undefined, 'physical', false).physical, 2);
});

test('S21 reduces terrestrial range with a floor of one', () => {
  const game = cast('S21');
  assert.ok(movementPaths(game, game.units[1]).every(path => path.length <= 1));
});

test('S25 doubles the next incoming damaging attack', () => {
  let game = cast('S25'); game.phase = 'combat';
  const attack = legalActions(game).find(a => a.type === 'attack' && a.target === 'enemy');
  assert.ok(attack);
  game = applyAction(game, attack, () => 0);
  assert.equal(game.units.some(unit => unit.card.uid === 'enemy'), false);
});

test('S26 halves the next incoming damaging attack', () => {
  let game = cast('S26'); game.active = 1; game.phase = 'combat';
  const attack = legalActions(game).find(a => a.type === 'attack' && a.target === 'ally');
  assert.ok(attack);
  game = applyAction(game, attack, () => 0);
  assert.equal(game.units.find(unit => unit.card.uid === 'ally')?.damage, 1);
});

for (const [id, channel] of [['S38', 'mental'], ['S39', 'physical']] as const) {
  test(`${id} weakens only its existing attack channel`, () => {
    const game = cast(id);
    const damage = attackDamage(game.units[1], undefined, channel, false);
    assert.equal(damage[channel], 1);
    assert.equal(damage[channel === 'mental' ? 'physical' : 'mental'], 0);
  });
}

test('legacy ordinary attack retains its damage', () => {
  const game = setup('C04'); game.phase = 'combat';
  const attack = legalActions(game).find(a => a.type === 'attack' && a.target === 'enemy');
  assert.ok(attack);
  assert.equal(applyAction(game, attack, () => 0).units.some(unit => unit.card.uid === 'enemy'), false);
});

test('marks survive evasion and armor, while ward consumes on one damage rounded to zero', () => {
  let game = cast('S25'); game.phase = 'combat';
  game.units[1].equipment = { uid: 'veil', id: 'E23' };
  let attack = legalActions(game).find(a => a.type === 'attack' && a.target === 'enemy')!;
  game = applyAction(game, attack, () => 0);
  assert.equal(game.units[1].fractured, true);
  game.units[0].attacked = false;
  game.units[0].card.id = 'C01';
  game.units[1].equipment = { uid: 'armor', id: 'E03' };
  attack = legalActions(game).find(a => a.type === 'attack' && a.target === 'enemy')!;
  game = applyAction(game, attack, () => 0);
  assert.equal(game.units[1].fractured, true);
  assert.equal(game.units[1].damage, 0);

  game = cast('S26'); game.active = 1; game.phase = 'combat';
  game.units[1].card.id = 'C01';
  attack = legalActions(game).find(a => a.type === 'attack' && a.target === 'ally')!;
  game = applyAction(game, attack, () => 0);
  assert.equal(game.units[0].damage, 0);
  assert.equal(game.units[0].warded, undefined);
});

test('weakening rejects duplicate casts without payment and public fields are detached', () => {
  let game = cast('S20');
  game.players[0].hand = [{ uid: 'again', id: 'S20' }];
  const before = structuredClone(game);
  assert.throws(() => applyAction(game, { type: 'play', card: 'again', source: 0, target: 'enemy' }, () => assert.fail('invalid action consumed RNG')), { message: 'Acción no disponible en este momento.' });
  assert.deepEqual(game, before);
  const observation = mediumObservation(game);
  assert.equal(observation.units[1].weakenUntil?.base, 2);
  observation.units[1].weakenUntil!.base = 99;
  assert.equal(game.units[1].weakenUntil?.base, 2);
  for (const difficulty of BOT_DIFFICULTIES) {
    const action = chooseBotAction(game, difficulty.id, () => 0.5);
    assert.ok(legalActions(game).some(candidate => JSON.stringify(candidate) === JSON.stringify(action)));
  }
});

test('terrestrial weakening cannot target Astral creatures and does not reduce their movement', () => {
  const game = setup('S21');
  game.units[1].card.id = 'M02';
  assert.ok(!legalActions(game).some(action => action.card === 'cast' && action.target === 'enemy'));
  assert.ok(movementPaths(game, game.units[1]).some(path => path[0] === 23));
});

test('E33 preserves fracture when secondary defenses stop damage', () => {
  let game = setup('S25');
  const attacker = makeUnit({ uid: 'a', id: 'C02' }, 0, 12, 0);
  const primary = makeUnit({ uid: 'p', id: 'C01' }, 1, 13, 0);
  const secondary = makeUnit({ uid: 's', id: 'N17' }, 1, 14, 0);
  attacker.equipment = { uid: 'arrow', id: 'E33' };
  primary.equipment = { uid: 'veil', id: 'E23' };
  secondary.equipment = { uid: 'armor', id: 'E03' };
  secondary.printed = { guard: 2 };
  game.units = [attacker, primary, secondary];
  const cast = legalActions(game).find(action => action.card === 'cast' && action.target === 's');
  assert.ok(cast);
  game = applyAction(game, cast, () => assert.fail('spell consumed RNG'));
  game = applyAction(game, { type: 'end' });
  game = applyAction(game, { type: 'end' });
  const attack = legalActions(game).find(action => action.type === 'attack' && action.unit === 'a' && action.target === 'p');
  assert.ok(attack);
  game = applyAction(game, attack, () => 0.25);
  assert.deepEqual(game.units.map(unit => unit.damage), [0, 0, 0]);
  assert.equal(game.units[1].evadeUsed, true);
  assert.equal(game.units[2].printed?.guard, undefined);
  assert.equal(game.units[2].fractured, true);
});
