import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyAction, createGame, legalActions, makeUnit } from './engine.ts';
import { mediumObservation } from './bots.ts';
import { mediumUtility } from './bots/medium.ts';
import type { CardId } from './cards.ts';

function setup(defense: CardId, weapon?: CardId) {
  let n = 0;
  let game = createGame('hotseat', () => n++ % 2 ? 0 : 0.9, undefined, ['C02', 'C01', defense, ...(weapon ? [weapon] : [])]);
  game.phase = 'deploy';
  game.players.forEach(player => Object.assign(player, { matter: 20, focus: 20, turns: 1 }));
  game.units = [makeUnit({ uid: 'source', id: 'C02' }, 0, 6, 0), makeUnit({ uid: 'target', id: 'C01' }, 1, 12, 0)];
  game.active = 1;
  game = applyAction(game, { type: 'play', card: `1-${defense}-0`, target: 'target' });
  game.active = 0;
  if (weapon) game = applyAction(game, { type: 'play', card: `0-${weapon}-0`, target: 'source' });
  game.phase = 'combat';
  return game;
}
function hit(game: ReturnType<typeof setup>, ...faces: number[]) {
  let i = 0;
  return applyAction(game, { type: 'attack', unit: 'source', target: 'target', attackType: 'physical' }, () => (faces[i++] - 0.5) / 6);
}

test('Veil avoids one ordinary hit including status and preserves Guard and bloodlust consumption', () => {
  let game = setup('E23');
  game.units[1].printed = { guard: 2 }; game.units[0].printed = { bloodlust: 2 };
  game = hit(game, 4);
  assert.equal(game.units[1].damage, 0); assert.equal(game.units[1].evadeUsed, true);
  assert.equal(game.units[1].printed?.guard, 2); assert.equal(game.units[0].printed?.bloodlust, undefined);
  assert.equal(game.pending, undefined); assert.equal(mediumObservation(game).units[1].evadeUsed, true);
  game.units[0].attacked = false;
  game = hit(game, 1); assert.equal(game.units[1].damage, 1);
});

test('Hiisi strictly beats the attack die and spends four attempts per game turn', () => {
  let game = setup('E30');
  for (const [attack, defense, damage] of [[3, 3, 2], [3, 4, 0], [1, 1, 2], [1, 2, 0], [1, 6, 2]] as const) {
    game.units[0].attacked = false; game.units[1].damage = 0;
    game = hit(game, attack, defense);
    assert.equal(game.units[1].damage, damage);
    game.pending = undefined;
  }
  assert.equal(game.units[1].evadeAttempts, 4);
  assert.equal(mediumObservation(game).units[1].evadeAttempts, 4);
  game.phase = 'discard'; game.players[0].hand = [];
  game = applyAction(game, { type: 'end' }, () => 0);
  assert.equal(game.units[1].evadeAttempts, undefined);
});

test('medium uses public Veil consumption when scoring an attack', () => {
  const game = setup('E23');
  const view = mediumObservation(game);
  const action = view.actions.find(action => action.type === 'attack' && action.target === 'target')!;
  const protectedScore = mediumUtility(action, view);
  view.units[1].evadeUsed = true;
  assert.ok(mediumUtility(action, view) > protectedScore);
  assert.equal(game.units[1].evadeUsed, undefined);
});

test('Needle bypasses evasion but not armor or Guard; Spear can be evaded', () => {
  let needle = setup('E30', 'E13');
  needle.units[1].printed = { guard: 2 };
  needle.units[1].extraEquipment = [{ uid: 'armor', id: 'E03' }];
  let calls = 0;
  needle = applyAction(needle, { type: 'attack', unit: 'source', target: 'target', attackType: 'physical' }, () => { calls++; return 0; });
  assert.equal(calls, 1); assert.equal(needle.units[1].evadeAttempts, undefined); assert.equal(needle.units[1].damage, 0);
  assert.equal(needle.units[1].printed?.guard, undefined);
  const spear = hit(setup('E23', 'E06'), 1);
  assert.equal(spear.units[1].damage, 0); assert.equal(spear.units[1].evadeUsed, true);
});

test('Hiisi can avoid opportunity hits but Veil cannot', () => {
  for (const gear of ['E23', 'E30'] as const) {
    let game = setup(gear);
    game.active = 1; game.phase = 'move';
    const move = legalActions(game).find(action => action.type === 'move' && action.unit === 'target')!;
    game = applyAction(game, move);
    let i = 0; const faces = [3, 4];
    game = applyAction(game, { type: 'opportunity', unit: 'source' }, () => (faces[i++] - 0.5) / 6);
    assert.equal(game.units[1].damage, gear === 'E23' ? 1 : 0);
    assert.equal(game.units[1].evadeUsed, undefined);
    assert.equal(game.units[1].evadeAttempts, gear === 'E30' ? 1 : undefined);
  }
});

test('Needle bypasses Hiisi on opportunity without spending a defense roll', () => {
  let game = setup('E30', 'E13');
  game.active = 1;
  game.phase = 'move';
  const move = legalActions(game).find(action => action.type === 'move' && action.unit === 'target')!;
  game = applyAction(game, move);
  const opportunity = legalActions(game).find(action => action.type === 'opportunity')!;
  let calls = 0;
  // Attack 3; an erroneous defense roll would be 6.
  game = applyAction(game, opportunity, () => {
    calls++;
    return calls === 1 ? 0.4 : 0.99;
  });
  assert.equal(calls, 1);
  assert.equal(game.units[1].damage, 1);
  assert.equal(game.units[1].evadeAttempts, undefined);
  assert.equal(game.units[1].cell, move.cell);
});

test('Crown consumes its exact UID before False Promise, preserving other slots and effective RES', () => {
  let game = setup('E17');
  game.units[1].extraEquipment = [{ uid: 'core', id: 'E09' }, { uid: 'heart', id: 'E29' }];
  game.units[1].resPenalty = 7;
  game.units[1].printed = { 'false-promise': 2, guard: 2 };
  game = hit(game, 1);
  assert.equal(game.units[1].damage, 0);
  assert.equal(game.units[1].resPenalty, 6);
  assert.deepEqual(game.units[1].extraEquipment?.map(item => item.uid), ['core', 'heart']);
  assert.deepEqual(game.players[1].grave.filter(card => card.id === 'E17').map(card => card.uid), ['1-E17-0']);
  assert.equal(game.units[1].printed?.['false-promise'], 2);
  game.units[0].attacked = false;
  game = hit(game, 1);
  assert.equal(game.units[1].printed?.doomed, 2);
  game.units[0].attacked = false;
  game = hit(game, 1);
  assert.equal(game.units.some(unit => unit.card.uid === 'target'), false);
});

test('a Condenada creature cannot be rescued by a newly equipped Crown', () => {
  let game = setup('E17');
  game.units[1].printed = { doomed: 2 };
  game.units[1].damage = 4;
  game = hit(game, 1);
  assert.equal(game.units.some(unit => unit.card.uid === 'target'), false);
  assert.equal(game.players[1].grave.filter(card => card.uid === '1-E17-0').length, 1);
});

test('Crown in an extra slot rescues from lethal opportunity without losing the other item', () => {
  let game = setup('E17');
  const target = game.units[1];
  target.extraEquipment = [target.equipment!];
  target.equipment = { uid: 'core', id: 'E09' };
  target.damage = 6;
  game.active = 1; game.phase = 'move';
  const move = legalActions(game).find(action => action.type === 'move' && action.unit === 'target')!;
  game = applyAction(game, move);
  game = applyAction(game, { type: 'opportunity', unit: 'source' }, () => 0.5);
  assert.equal(game.units[1].damage, 6);
  assert.equal(game.units[1].equipment?.uid, 'core');
  assert.deepEqual(game.units[1].extraEquipment, []);
  assert.equal(game.players[1].grave.filter(card => card.uid === '1-E17-0').length, 1);
});

test('Proyección spends Crown without reincarnation until the hybrid actually dies', () => {
  let game = setup('E17');
  game.units[1].card.id = 'H01';
  game.units[1].damage = 1;
  game.phase = 'deploy';
  game.players[0].hand.push({ uid: 'projection', id: 'H03' });
  game = applyAction(game, { type: 'play', card: 'projection', source: 0, target: 'target' });
  assert.equal(game.units[1].damage, 2);
  assert.equal(game.units[1].equipment, undefined);
  assert.equal(game.pending, undefined);
  assert.deepEqual(game.reincarnations, []);
  const crown = [{ uid: '1-E17-0', id: 'E17' }];
  assert.deepEqual(game.players[1].grave, crown);
  game.phase = 'combat';
  game = hit(game, 1);
  assert.deepEqual(game.pending, { kind: 'reincarnate', owner: 1, card: { uid: 'target', id: 'H01' } });
  const { matter, focus } = game.players[1];
  game = applyAction(game, { type: 'reincarnate', choice: 'yes' }, () => 0);
  assert.deepEqual(game.players[1].deck.at(-1), { uid: 'target', id: 'H01' });
  assert.deepEqual(game.players[1].grave, crown);
  assert.deepEqual([game.players[1].matter, game.players[1].focus], [matter - 1, focus - 1]);
});
