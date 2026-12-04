import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyAction, createGame, legalActions, makeUnit, remainingRes } from './engine.ts';
import { mediumObservation } from './bots.ts';

for (const [id, effect] of [
  ['N10', 'guard'], ['N37', 'scapegoat'], ['N19', 'knights-promise'],
  ['N13', 'spotlight'], ['N15', 'false-promise'],
] as const) {
  test(`${effect} is offered on its mythic creature's qualifying hit`, () => {
    let n = 0;
    let game = createGame('hotseat', () => n++ % 2 ? 0 : 0.9, undefined, [id, ...Array(15).fill('C01')]);
    game.active = 0; game.phase = 'combat';
    game.players[0].turns = game.players[1].turns = 2;
    game.units = [makeUnit({ id, uid: 'attacker' }, 0, 6, 0), makeUnit({ id: 'C01', uid: 'target' }, 1, 12, 0)];
    const attack = legalActions(game).find(action => action.type === 'attack' && action.target === 'target');
    assert.ok(attack);
    game = applyAction(game, attack, () => 0.5);
    assert.deepEqual(legalActions(game).filter(action => action.type === 'effect').map(action => action.effect), [effect]);
    game = applyAction(game, { type: 'effect', effect }, () => 0.5);
    assert.equal(game.units.find(unit => unit.card.uid === 'attacker')?.printed?.[effect], 3);
  });
}

function defenseGame() {
  let n = 0;
  const game = createGame('hotseat', () => n++ % 2 ? 0 : 0.9, undefined, ['N10', ...Array(15).fill('C01')]);
  game.active = 0; game.phase = 'combat';
  game.players[0].turns = game.players[1].turns = 2;
  game.units = [makeUnit({ id: 'C01', uid: 'attacker' }, 0, 6, 0), makeUnit({ id: 'C01', uid: 'target' }, 1, 12, 0)];
  return game;
}

function strike(game: ReturnType<typeof defenseGame>, target = 'target', roll = 0) {
  const action = legalActions(game).find(a => a.type === 'attack' && a.target === target);
  assert.ok(action);
  return applyAction(game, action, () => roll);
}

test('guard consumes on the first positive direct hit, not opportunity, and expires at own start', () => {
  let game = defenseGame();
  game.units[1].printed = { guard: 3 };
  let hit = strike(game);
  assert.equal(hit.units[1].damage, 0);
  assert.equal(hit.units[1].printed?.guard, undefined);
  game.active = 1; game.phase = 'move';
  const move = legalActions(game).find(a => a.type === 'move' && a.unit === 'target' && a.cell === 13);
  assert.ok(move);
  game = applyAction(game, move, () => 0.5);
  game = applyAction(game, { type: 'opportunity', unit: 'attacker' }, () => 0.5);
  assert.equal(game.units[1].damage, 1);
  assert.equal(game.units[1].printed?.guard, 3);
  game.active = 0; game.phase = 'discard'; game.players[0].hand = [];
  hit = applyAction(game, { type: 'end' }, () => 0.5);
  assert.equal(hit.phase, 'end-turn');
  hit = applyAction(hit, { type: 'end' }, () => 0.5);
  assert.equal(hit.units[1].printed?.guard, undefined);
});

test('scapegoat chooses highest RES then lowest printed attack without recursive guard', () => {
  const game = defenseGame();
  game.units[1].printed = { scapegoat: 3 };
  const ally = makeUnit({ id: 'C01', uid: 'ally' }, 1, 13, 0);
  ally.printed = { guard: 3 }; ally.damage = 2;
  game.units.push(ally, makeUnit({ id: 'C02', uid: 'other' }, 0, 18, 0));
  const result = strike(game);
  assert.equal(result.units[1].damage, 0);
  assert.equal(result.units[1].printed?.scapegoat, undefined);
  assert.equal(result.units[2].damage, 3);
  assert.equal(result.units[2].printed?.guard, 3);
  assert.equal(result.units[3].damage, 0);
});

test('knights promise distributes one per adjacent ally and conserves the remainder', () => {
  const game = defenseGame();
  game.units[1].printed = { 'knights-promise': 3 };
  game.units.push(makeUnit({ id: 'C01', uid: 'east' }, 1, 13, 0), makeUnit({ id: 'C01', uid: 'south' }, 1, 18, 0));
  const result = strike(game, 'target', 0.99);
  assert.deepEqual(result.units.map(unit => unit.damage), [0, 1, 1, 1]);
  assert.equal(result.units[1].printed?.['knights-promise'], undefined);
});

test('spotlight intercepts only legal adjacent attacks and increases positive damage after guard', () => {
  const game = defenseGame();
  game.units[1].cell = 7;
  const center = makeUnit({ id: 'C01', uid: 'center' }, 1, 12, 0);
  center.printed = { spotlight: 3, guard: 3 };
  game.units.push(center);
  assert.deepEqual(legalActions(game).filter(a => a.type === 'attack').map(a => a.target), ['center']);
  let result = strike(game, 'center');
  assert.equal(result.units[2].damage, 0);
  assert.equal(result.units[2].printed?.guard, undefined);
  game.units[2].printed = { spotlight: 3 };
  result = strike(game, 'center');
  assert.equal(result.units[2].damage, 2);
  game.units[0].cell = 1;
  assert.ok(legalActions(game).some(a => a.type === 'attack' && a.target === 'target'));
});

test('false promise survives one lethal event; healing cannot avert end-of-turn condemnation', () => {
  const game = defenseGame();
  game.units[1].damage = 4;
  game.units[1].printed = { 'false-promise': 3 };
  let result = strike(game);
  assert.equal(remainingRes(result.units[1]), 1);
  assert.equal(result.units[1].printed?.doomed, 3);
  assert.equal(result.players[1].grave.length, 0);
  result.players[0].hand = []; result.phase = 'discard';
  result = applyAction(result, { type: 'end' }, () => 0.5);
  assert.equal(result.phase, 'end-turn');
  result = applyAction(result, { type: 'end' }, () => 0.5);
  result.units[1].damage = 0;
  result.phase = 'discard'; result.players[1].hand = [];
  result = applyAction(result, { type: 'end' }, () => 0.5);
  assert.equal(result.phase, 'end-turn');
  result = applyAction(result, { type: 'end' }, () => 0.5);
  assert.ok(!result.units.some(u => u.card.uid === 'target'));
  assert.equal(result.players[1].grave.filter(card => card.uid === 'target').length, 1);
});

test('a subsequent lethal event destroys a condemned creature and public timers are detached', () => {
  const game = defenseGame();
  game.units[1].damage = 4;
  game.units[1].printed = { 'false-promise': 3 };
  let result = strike(game);
  Object.assign(result.units[1].printed!, { secret: 42 });
  const observed = mediumObservation(result).units[1];
  assert.deepEqual(observed.printed, { doomed: 3 });
  observed.printed!.doomed = 99;
  assert.equal(result.units[1].printed!.doomed, 3);
  result.units.push(makeUnit({ id: 'C01', uid: 'second' }, 0, 13, 0));
  result = applyAction(result, legalActions(result).find(a => a.type === 'attack' && a.unit === 'second' && a.target === 'target')!, () => 0);
  assert.ok(!result.units.some(u => u.card.uid === 'target'));
});

test('no redistribution recipient leaves damage and attack effect on the original target', () => {
  const game = defenseGame();
  game.units[0].card.id = 'N03';
  game.units[1].printed = { scapegoat: 3 };
  let result = strike(game, 'target', 0.5);
  assert.equal(result.units[1].damage, 1);
  assert.equal(result.units[1].printed?.scapegoat, undefined);
  result = applyAction(result, { type: 'effect', effect: 'rend' }, () => 0.5);
  assert.equal(result.units[1].resPenalty, 1);
});

test('Chivo transfers damage without retargeting Hendidura', () => {
  const game = defenseGame();
  game.units[0].card.id = 'N03';
  game.units[1].printed = { scapegoat: 3 };
  game.units.push(makeUnit({ id: 'C01', uid: 'recipient' }, 1, 13, 0));
  let result = strike(game, 'target', 0.5);
  assert.deepEqual(result.units.slice(1).map(unit => unit.damage), [0, 1]);
  result = applyAction(result, { type: 'effect', effect: 'rend' }, () => 0.5);
  assert.deepEqual(result.units.slice(1).map(unit => unit.resPenalty), [1, 0]);
});

test('false promise remains armed until actual discard-end and saves lethal opportunity', () => {
  const game = defenseGame();
  game.active = 1; game.phase = 'move';
  game.units[1].damage = 4;
  game.units[1].printed = { 'false-promise': 2 };
  const move = legalActions(game).find(a => a.type === 'move' && a.unit === 'target' && a.cell === 13);
  assert.ok(move);
  let result = applyAction(game, move, () => 0.5);
  result = applyAction(result, { type: 'opportunity', unit: 'attacker' }, () => 0.5);
  assert.equal(remainingRes(result.units[1]), 1);
  assert.equal(result.units[1].printed?.doomed, 3);
  result.phase = 'discard'; result.players[1].hand = [];
  result = applyAction(result, { type: 'end' }, () => 0.5);
  assert.ok(result.units.some(u => u.card.uid === 'target'));
});
