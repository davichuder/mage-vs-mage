import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyAction, createGame, legalActions, makeUnit, movementPaths, remainingRes } from './engine.ts';
import { mediumObservation, chooseBotAction } from './bots.ts';

const rng = (() => { let n = 0; return () => n++ % 2 ? 0 : 0.9; })();

test('equipment occupies one slot per family and rejects enemy or occupied targets without mutation', () => {
  let game = createGame('hotseat', rng, undefined, ['C01', 'E01', 'E02', 'E16', 'E31']);
  game.active = 0;
  game.phase = 'deploy';
  game.players[0].matter = game.players[0].focus = 20;
  game.units = [makeUnit({ uid: 'ally', id: 'C01' }, 0, 6, 0), makeUnit({ uid: 'enemy', id: 'C01' }, 1, 12, 0)];
  game = applyAction(game, { type: 'play', card: '0-E01-0', target: 'ally' }, rng);
  for (const action of [{ type: 'play', card: '0-E02-0', target: 'ally' }, { type: 'play', card: '0-E16-0', target: 'enemy' }] as const) {
    const before = structuredClone(game);
    assert.ok(!legalActions(game).some(candidate => JSON.stringify(candidate) === JSON.stringify(action)));
    assert.throws(() => applyAction(game, action, rng), /Acción no disponible/);
    assert.deepEqual(game, before);
  }
  for (const id of ['E16', 'E31']) game = applyAction(game, { type: 'play', card: `0-${id}-0`, target: 'ally' }, rng);
  assert.deepEqual([game.units[0].equipment?.uid, ...((game.units[0] as any).extraEquipment ?? []).map((card: { uid: string }) => card.uid)], ['0-E01-0', '0-E16-0', '0-E31-0']);
});

test('boots compose for land but do not change astral movement', () => {
  const game = createGame('hotseat', rng);
  for (const id of ['C01', 'M01'] as const) {
    const unit = makeUnit({ uid: 'carrier', id }, 0, 7, 0);
    game.units = [unit];
    const before = movementPaths(game, unit);
    unit.equipment = { uid: 'boots', id: 'E01' };
    unit.extraEquipment = [{ uid: 'hermes', id: 'E27' }];
    const after = movementPaths(game, unit);
    if (id === 'M01') {
      assert.deepEqual(after, before);
      unit.printed = { anchor: 2 };
      assert.ok(movementPaths(game, unit).every(path => path.length === 1));
    }
    else assert.ok(after.some(path => path.length > 1));
  }
});

test('Vital and Tarasca bonuses coexist, grow only to six, and Troll heals at owner start', () => {
  let game = createGame('hotseat', rng, undefined, ['C01', 'E09', 'E12', 'E29']);
  game.active = 0; game.phase = 'discard';
  const unit = makeUnit({ uid: 'carrier', id: 'C01' }, 0, 6, 0);
  unit.equipment = { uid: 'vital', id: 'E09' };
  unit.extraEquipment = [{ uid: 'heart', id: 'E29' }];
  unit.tarascaRes = 5;
  game.units = [unit];
  assert.equal(remainingRes(unit), 12);
  game = applyAction(game, { type: 'end' }, rng);
  assert.equal(game.phase, 'end-turn');
  game = applyAction(game, { type: 'end' }, rng);
  assert.equal(game.units[0].tarascaRes, 6);
  assert.equal(remainingRes(game.units[0]), 13);
  game.units[0].equipment = { uid: 'troll', id: 'E12' };
  game.units[0].damage = 1;
  game.active = 1; game.phase = 'discard';
  game = applyAction(game, { type: 'end' }, rng);
  assert.equal(game.phase, 'end-turn');
  game = applyAction(game, { type: 'end' }, rng);
  assert.equal(game.units[0].damage, 0);
  game.active = 1; game.phase = 'discard';
  game = applyAction(game, { type: 'end' }, rng);
  assert.equal(game.phase, 'end-turn');
  game = applyAction(game, { type: 'end' }, rng);
  assert.equal(game.units[0].damage, 0);
});

test('mixed weapons, armor and original critical channel resolve together', () => {
  for (const [roll, damage] of [[1, 4], [6, 6]] as const) {
    let game = createGame('hotseat', rng);
    game.active = 0; game.phase = 'combat'; game.players[0].turns = 1;
    const attacker = makeUnit({ uid: 'a', id: 'C02' }, 0, 6, 0);
    attacker.equipment = { uid: 'blade', id: 'E02' };
    attacker.extraEquipment = [{ uid: 'mythic', id: 'E31' }];
    const target = makeUnit({ uid: 'b', id: 'C01' }, 1, 12, 0);
    target.equipment = { uid: 'shield', id: 'E03' };
    target.extraEquipment = [{ uid: 'armor', id: 'E26' }];
    target.tarascaRes = 6;
    game.units = [attacker, target];
    game = applyAction(game, { type: 'attack', unit: 'a', target: 'b', attackType: 'physical' }, () => (roll - 1) / 6);
    assert.equal(game.units.find(piece => piece.card.uid === 'b')!.damage, damage);
  }
});

test('mental weapon and helmet apply to their channel and H02 keeps legacy choice', () => {
  let game = createGame('hotseat', rng);
  game.active = 0; game.phase = 'combat'; game.players[0].turns = 1;
  const attacker = makeUnit({ uid: 'a', id: 'C02' }, 0, 6, 0);
  attacker.equipment = { uid: 'legacy', id: 'H02' };
  attacker.extraEquipment = [{ uid: 'ghost', id: 'E18' }];
  const target = makeUnit({ uid: 'b', id: 'C01' }, 1, 12, 0);
  target.equipment = { uid: 'helmet', id: 'E16' };
  game.units = [attacker, target];
  assert.deepEqual(legalActions(game).filter(action => action.type === 'attack' && action.target === 'b').map(action => action.attackType), ['physical', 'mental']);
  game = applyAction(game, { type: 'attack', unit: 'a', target: 'b', attackType: 'mental' }, () => 5 / 6);
  assert.equal(game.units[1].damage, 4);
});

test('unknown equipment remains unsupported', () => {
  assert.throws(() => createGame('hotseat', rng, undefined, ['E99']), /Unsupported card: E99/);
});

test('public observations copy every equipped UID and active bonus without private fields', () => {
  const game = createGame('hotseat', rng);
  const unit = makeUnit({ uid: 'carrier', id: 'C01' }, 0, 6, 0);
  unit.equipment = { uid: 'body', id: 'E01' };
  unit.extraEquipment = [{ uid: 'mind', id: 'E16' }, { uid: 'heart', id: 'E29' }];
  unit.tarascaRes = 2;
  Object.assign(unit.extraEquipment[0], { secret: 'hidden' });
  game.units = [unit];
  const observed = mediumObservation(game).units[0];
  assert.deepEqual(observed.extraEquipment, [{ uid: 'mind', id: 'E16' }, { uid: 'heart', id: 'E29' }]);
  assert.equal(observed.tarascaRes, 2);
  observed.extraEquipment![0].uid = 'changed';
  assert.equal(unit.extraEquipment[0].uid, 'mind');
  for (const difficulty of ['medium', 'hard'] as const) assert.ok(chooseBotAction(game, difficulty, () => 0));
});

test('destruction conserves all attached card UIDs through normal settlement', () => {
  let game = createGame('hotseat', rng);
  game.active = 0; game.phase = 'combat'; game.players[0].turns = 1;
  const attacker = makeUnit({ uid: 'a', id: 'C02' }, 0, 6, 0);
  const target = makeUnit({ uid: 'b', id: 'C01' }, 1, 12, 0);
  target.damage = 4;
  target.equipment = { uid: 'body', id: 'E01' };
  target.extraEquipment = [{ uid: 'mind', id: 'E16' }, { uid: 'hybrid', id: 'E31' }];
  game.units = [attacker, target];
  game = applyAction(game, { type: 'attack', unit: 'a', target: 'b', attackType: 'physical' }, () => 0);
  if (game.pending?.kind === 'reincarnate') game = applyAction(game, { type: 'reincarnate', choice: 'no' }, rng);
  assert.deepEqual(game.players[1].grave.map(card => card.uid).sort(), ['b', 'body', 'hybrid', 'mind']);
});

test('Tarasca grows at the end of the turn, not when entering discard', () => {
  let game = createGame('hotseat', rng, undefined, ['C01', 'E29']);
  game.active = 0;
  game.phase = 'combat';
  const unit = makeUnit({ uid: 'carrier', id: 'C01' }, 0, 6, 0);
  unit.equipment = { uid: 'heart', id: 'E29' };
  game.units = [unit];
  game = applyAction(game, { type: 'end' }, rng);
  assert.equal(game.units[0].tarascaRes, undefined);
  game = applyAction(game, { type: 'end' }, rng);
  assert.equal(game.phase, 'end-turn');
  game = applyAction(game, { type: 'end' }, rng);
  assert.equal(game.units[0].tarascaRes, 2);
});
