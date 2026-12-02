import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyAction, createGame, legalActions, makeUnit } from './engine.ts';
import type { CardId } from './cards.ts';
import { seededRng } from './simulation.ts';

test('status immunities remove only the protected effect from legal attack choices', () => {
  for (const [gear, attacker, absent, expected] of [
    ['E08', 'C01', 'push', ['bleed', 'rend']],
    ['E25', 'C01', 'bleed', ['push', 'rend']],
    ['E24', 'M01', 'vertigo', []],
  ] as const) {
    let n = 0;
    let game = createGame('hotseat', () => n++ % 2 ? 0 : 0.9, undefined, [attacker, 'C01', gear]);
    game.active = 1; game.phase = 'deploy'; game.players[0].turns = game.players[1].turns = 1;
    game.players[1].matter = game.players[1].focus = 20;
    const source = makeUnit({ uid: 'source', id: attacker }, 0, 6, 0);
    const target = makeUnit({ uid: 'target', id: 'C01' }, 1, 12, 0);
    game.units = [source, target];
    const equip = legalActions(game).find(action => action.type === 'play' && action.card === `1-${gear}-0` && action.target === 'target');
    assert.ok(equip);
    game = applyAction(game, equip, () => 0);
    game.active = 0; game.phase = 'combat';
    const attack = legalActions(game).find(action => action.type === 'attack' && action.target === 'target')!;
    game = applyAction(game, attack, () => 2 / 6);
    assert.equal(game.units[1].damage, 1);
    assert.deepEqual(legalActions(game).filter(action => action.type === 'effect').map(action => action.effect), expected);
    const before = structuredClone(game);
    assert.throws(() => applyAction(game, { type: 'effect', effect: absent }, () => 0), /Acción no disponible/);
    assert.deepEqual(game, before);
  }
});

test('immunity prevents the printed status without offering unrelated effects', () => {
  for (const [gear, attacker] of [['E08', 'N05'], ['E25', 'N12'], ['E24', 'N30']] as [CardId, CardId][]) {
    let n = 0;
    let game = createGame('hotseat', () => n++ % 2 ? 0 : 0.9, undefined, [attacker, 'C01', gear]);
    game.active = 1; game.phase = 'deploy'; game.players[0].turns = game.players[1].turns = 1;
    game.players[1].matter = game.players[1].focus = 20;
    game.units = [makeUnit({ uid: 'source', id: attacker }, 0, 6, 0), makeUnit({ uid: 'target', id: 'C01' }, 1, 12, 0)];
    const equip = legalActions(game).find(action => action.type === 'play' && action.card === `1-${gear}-0` && action.target === 'target');
    assert.ok(equip);
    game = applyAction(game, equip, () => 0);
    game.active = 0; game.phase = 'combat';
    const attack = legalActions(game).find(action => action.type === 'attack' && action.target === 'target');
    assert.ok(attack);
    game = applyAction(game, attack, () => 3 / 6);
    assert.ok(game.units.find(unit => unit.card.uid === 'target')!.damage > 0);
    assert.equal(game.pending, undefined);
  }
});

test('Unstoppable Spear bypasses armor and leaves an unused Guard intact', () => {
  for (const spear of [false, true]) {
    let n = 0;
    let game = createGame('hotseat', () => n++ % 2 ? 0 : 0.9, undefined, ['C02', 'C01', 'E26', ...(spear ? ['E06' as const] : [])]);
    game.phase = 'deploy';
    game.players.forEach(player => Object.assign(player, { matter: 5, focus: 5, turns: 1 }));
    game.units = [makeUnit({ uid: 'source', id: 'C02' }, 0, 6, 0), makeUnit({ uid: 'target', id: 'C01' }, 1, 12, 0)];
    game.active = 1;
    game = applyAction(game, { type: 'play', card: '1-E26-0', target: 'target' });
    game.units[1].printed = { guard: 2 };
    game.active = 0;
    if (spear) game = applyAction(game, { type: 'play', card: '0-E06-0', target: 'source' });
    game.phase = 'combat';
    const hit = applyAction(game, { type: 'attack', unit: 'source', target: 'target', attackType: 'physical' }, () => 0);
    assert.equal(hit.units[1].damage, spear ? 2 : 0);
    assert.equal(hit.units[1].printed?.guard, spear ? 2 : undefined);
  }
});

test('a mixed ordinary hit applies physical and mental damage to the mage before victory', () => {
  let n = 0;
  let game = createGame('hotseat', () => n++ % 2 ? 0 : 0.9, undefined, ['C02', 'E31']);
  game.active = 0; game.phase = 'deploy';
  Object.assign(game.players[0], { matter: 5, focus: 5, turns: 1 });
  game.units = [makeUnit({ uid: 'source', id: 'C02' }, 0, 18, 0)];
  game = applyAction(game, { type: 'play', card: '0-E31-0', target: 'source' });
  game.phase = 'combat';
  Object.assign(game.players[1], { health: 4, sanity: 5 });
  const hit = applyAction(game, { type: 'attack', unit: 'source', target: 'mage-1', attackType: 'physical' }, () => 0);
  assert.deepEqual([hit.players[1].health, hit.players[1].sanity, hit.winner], [0, 3, 0]);
});

test('Unstoppable Spear leaves Guard intact and still transfers damage', () => {
  let game = createGame('hotseat', seededRng(923), undefined, ['C02', 'C01', 'E06']);
  const attacker = makeUnit({ uid: 'attacker', id: 'C02' }, 0, 6, 0);
  const target = makeUnit({ uid: 'target', id: 'C01' }, 1, 12, 0);
  const recipient = makeUnit({ uid: 'recipient', id: 'C01' }, 1, 13, 0);
  target.printed = { guard: 2, scapegoat: 2 };
  game.units = [attacker, target, recipient];
  Object.assign(game, { active: 0, phase: 'deploy' });
  Object.assign(game.players[0], { turns: 1, matter: 4 });
  game = applyAction(game, { type: 'play', card: '0-E06-0', target: 'attacker' });
  game.phase = 'combat';
  const result = applyAction(game, { type: 'attack', unit: 'attacker', target: 'target', attackType: 'physical' }, () => 0);
  assert.deepEqual(result.units.map(unit => unit.damage), [0, 0, 2]);
  assert.deepEqual(result.units[1].printed, { guard: 2 });
});
