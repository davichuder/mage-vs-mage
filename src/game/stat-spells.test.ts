import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyAction, createGame, legalActions, makeUnit, remainingRes } from './engine.ts';
import type { CardId } from './cards.ts';
import { BOT_DIFFICULTIES, chooseBotAction, mediumObservation } from './bots.ts';

function setup(id: CardId) {
  let n = 0;
  const game = createGame('hotseat', () => n++ % 2 ? 0 : 0.9, undefined, [id]);
  game.active = 0; game.phase = 'deploy';
  for (const player of game.players) Object.assign(player, { hand: [], deck: [], grave: [], matter: 20, focus: 20, turns: 1 });
  game.units = [makeUnit({ uid: 'ally', id: 'C02' }, 0, 6, 0), makeUnit({ uid: 'enemy', id: 'C03' }, 1, 12, 0)];
  return game;
}

function cast(game: ReturnType<typeof setup>, id: CardId, target: string) {
  game.players[game.active].hand = [{ uid: 'spell', id }];
  const action = legalActions(game).find(a => a.card === 'spell' && a.target === target);
  assert.ok(action);
  return applyAction(game, action, () => assert.fail('spell consumed RNG'));
}

test('S19 reduces effective maximum without spending marks', () => {
  let game = setup('S19');
  game.units[1].card.id = 'C02';
  game.units[1].fractured = true;
  game = cast(game, 'S19', 'enemy');
  assert.equal(remainingRes(game.units[1]), 1);
  assert.equal(game.units[1].fractured, true);
});

test('S19 settles lethal reduction and rejects the resistance floor without payment', () => {
  let game = setup('S19');
  game.units[1].card.id = 'C02'; game.units[1].damage = 1;
  game.units[1].fractured = true;
  game = cast(game, 'S19', 'enemy');
  assert.equal(game.units.some(u => u.card.uid === 'enemy'), false);
  assert.equal(game.players[1].grave.filter(c => c.uid === 'enemy').length, 1);
  game.units.push(makeUnit({ uid: 'floor', id: 'C02' }, 1, 12, 0));
  game.units.at(-1)!.resPenalty = 2;
  game.players[0].hand = [{ uid: 'again', id: 'S19' }];
  const before = structuredClone(game);
  assert.throws(() => applyAction(game, { type: 'play', card: 'again', source: 0, target: 'floor' }, () => assert.fail('invalid action consumed RNG')), { message: 'Acción no disponible en este momento.' });
  assert.deepEqual(game, before);
});

test('S37 raises current and maximum resistance', () => {
  let game = setup('S37');
  game.units[0].damage = 1;
  game = cast(game, 'S37', 'ally');
  assert.equal(remainingRes(game.units[0]), 4);
  assert.equal(game.units[0].damage, 1);
});

test('S27 uses target printed attack on the next creature attack', () => {
  let game = setup('S27');
  game.units[1].card.id = 'C01';
  game = cast(game, 'S27', 'ally');
  game.phase = 'combat';
  const action = legalActions(game).find(a => a.type === 'attack' && a.target === 'enemy');
  assert.ok(action);
  game = applyAction(game, action, () => 0);
  assert.equal(game.units.find(u => u.card.uid === 'enemy')?.damage, 1);
});

test('Crown retains the effective resistance deficit after repeated penalties', () => {
  let game = setup('S37');
  game.units[1].card.id = 'C02';
  game.units[1].equipment = { uid: 'crown', id: 'E17' };
  const pair = () => { const u = game.units.find(x => x.card.uid === 'enemy')!; return [remainingRes(u) + u.damage, remainingRes(u)]; };
  assert.deepEqual(pair(), [3, 3]);
  game.active = 1; game = cast(game, 'S37', 'enemy'); game.active = 0;
  assert.deepEqual(pair(), [5, 5]);
  game = cast(game, 'H03', 'enemy');
  assert.deepEqual(pair(), [5, 3]);
  game = cast(game, 'S19', 'enemy');
  assert.deepEqual(pair(), [3, 1]);
  game = cast(game, 'S19', 'enemy');
  assert.deepEqual(pair(), [1, 1]);
  assert.equal(game.players[1].grave.filter(c => c.uid === 'crown').length, 1);
});

test('mirror is public, survives mage attacks and is consumed by a dodged creature attack', () => {
  let game = setup('S27');
  game = cast(game, 'S27', 'ally');
  const view = mediumObservation(game);
  assert.equal(view.units[0].mirrorAttack, true);
  for (const difficulty of BOT_DIFFICULTIES) {
    const action = chooseBotAction(game, difficulty.id, () => 0.5);
    assert.ok(legalActions(game).some(candidate => JSON.stringify(candidate) === JSON.stringify(action)));
  }
  game.units[0].cell = 18; game.units[1].cell = 13; game.phase = 'combat';
  const mage = legalActions(game).find(a => a.type === 'attack' && a.target === 'mage-1');
  assert.ok(mage);
  game = applyAction(game, mage, () => 0);
  assert.equal(game.units[0].mirrorAttack, true);
  game.units[0].attacked = false; game.units[0].cell = 6; game.units[1].cell = 12;
  game.units[1].equipment = { uid: 'veil', id: 'E23' };
  const attack = legalActions(game).find(a => a.type === 'attack' && a.target === 'enemy');
  assert.ok(attack);
  game = applyAction(game, attack, () => 0);
  assert.equal(game.units[0].mirrorAttack, undefined);
  assert.equal(game.units[1].damage, 0);
});

test('legacy resistance and ordinary attacks retain their behavior', () => {
  let game = setup('C04');
  assert.equal(remainingRes(game.units[0]), 3);
  game.phase = 'combat';
  const action = legalActions(game).find(a => a.type === 'attack' && a.target === 'enemy');
  assert.ok(action);
  game = applyAction(game, action, () => 0);
  assert.equal(game.units.some(u => u.card.uid === 'enemy'), false);
});

test('Mirror borrows only for E33 primary; secondary Guard applies', () => {
  let game = setup('S27');
  game.units[0].equipment = { uid: 'arrow', id: 'E33' };
  game.units[1].card.id = 'N14';
  const rear = makeUnit({ uid: 'rear', id: 'C01' }, 1, 18, 0);
  rear.printed = { guard: 2 };
  game.units.push(rear);
  game = cast(game, 'S27', 'ally');
  game.phase = 'combat';
  const attack = legalActions(game).find(a => a.type === 'attack' && a.target === 'enemy');
  assert.ok(attack);
  game = applyAction(game, attack, () => 0);
  assert.deepEqual(game.units.map(unit => unit.damage), [0, 3, 1]);
  assert.equal(game.units[0].mirrorAttack, undefined);
  assert.equal(game.units[2].printed?.guard, undefined);
});
