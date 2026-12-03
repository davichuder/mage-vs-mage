import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyAction, createGame, legalActions, makeUnit } from './engine.ts';
import { chooseBotAction, mediumObservation } from './bots.ts';
import { chooseMediumAction } from './bots/medium.ts';
import type { Game } from './engine.ts';

function opened(weapon: 'E20' | 'E35' = 'E20', defense: 'E30' | 'E23' = 'E30'): Game {
  let n = 0;
  let game = createGame('hotseat', () => n++ % 2 ? 0 : 0.9);
  game.active = 0; game.phase = 'combat'; game.pending = undefined;
  const source = makeUnit({ uid: 'source', id: 'C02' }, 0, 6, 0);
  source.equipment = { uid: 'mind', id: weapon };
  const repeat = makeUnit({ uid: 'repeat', id: 'C01' }, 1, 12, 0);
  repeat.equipment = { uid: 'armor', id: 'E01' };
  const fresh = makeUnit({ uid: 'fresh', id: 'C01' }, 1, 7, 0);
  fresh.equipment = { uid: 'horn', id: defense };
  game.units = [source, repeat, fresh];
  game = applyAction(game, { type: 'attack', unit: 'source', target: 'repeat', attackType: 'physical' }, () => 0);
  assert.equal(game.pending?.kind, 'chain');
  return game;
}

function revealed(face: number): Game {
  return applyAction(opened(), { type: 'roll-chain' }, () => (face - 0.5) / 6);
}

function pick(game: Game, value: number, guided = false) {
  let calls = 0;
  const action = chooseBotAction(game, guided ? 'easy-guided' : 'medium', () => { calls++; return guided && calls === 1 ? 0 : value; });
  assert.ok(action);
  assert.equal(calls, guided ? 2 : 1);
  assert.ok(legalActions(game).some(candidate => JSON.stringify(candidate) === JSON.stringify(action)));
  return action;
}

function loss(game: Game, action: ReturnType<typeof pick>, defense: number): number {
  const before = game.units.filter(unit => unit.owner === 1).reduce((sum, unit) => sum + unit.damage, 0);
  const next = applyAction(game, action, () => (defense - 0.5) / 6);
  return next.units.filter(unit => unit.owner === 1).reduce((sum, unit) => sum + unit.damage, 0) - before;
}

test('revealed Divine Mind improves target preference without changing finish probability or guided play', () => {
  const game = revealed(6);
  const original = structuredClone(game);
  const view = mediumObservation(game);
  const grid = [0.05, 0.2, 0.35, 0.5, 0.65, 0.75, 0.85, 0.95];
  assert.equal(pick(game, 0.35, true).target, 'repeat');
  assert.equal(pick(game, 0.35).target, 'fresh');
  assert.equal(chooseMediumAction(view, () => 0.35)?.target, 'fresh');
  const baselineLoss = grid.flatMap(value => [1, 2, 3, 4, 5, 6].map(face => loss(game, pick(game, value, true), face)));
  const mediumLoss = grid.flatMap(value => [1, 2, 3, 4, 5, 6].map(face => loss(game, pick(game, value), face)));
  const baselineAverage = baselineLoss.reduce((a, b) => a + b, 0) / baselineLoss.length;
  const mediumAverage = mediumLoss.reduce((a, b) => a + b, 0) / mediumLoss.length;
  assert.equal(baselineAverage, 2.375);
  assert.ok(mediumAverage > baselineAverage, `${mediumAverage} vs ${baselineAverage}`);
  for (let face = 1; face <= 6; face++) {
    assert.equal(loss(game, pick(game, 0.35, true), face), 1);
    assert.equal(loss(game, pick(game, 0.35), face), 4);
  }
  console.log(`E20 grid resolved loss: guided baseline ${baselineAverage}, Medium ${mediumAverage}`);
  for (let i = 0; i < 1000; i++) {
    const value = (i + 0.5) / 1000;
    assert.equal(pick(game, value).type === 'finish-chain', pick(game, value, true).type === 'finish-chain');
  }
  assert.deepEqual(game, original);
  view.units[0].damage = 99;
  assert.deepEqual(game, original);
});

test('low roll, capped equal-value target and unrevealed chain retain baseline decisions', () => {
  const low = revealed(2);
  assert.equal(pick(low, 0.87).target, 'fresh');
  assert.equal(pick(low, 0.87, true).target, 'fresh');
  for (let i = 0; i < 1000; i++) {
    const value = (i + 0.5) / 1000;
    assert.equal(pick(low, value).type === 'finish-chain', pick(low, value, true).type === 'finish-chain');
  }
  const tied = revealed(6);
  tied.units.find(unit => unit.card.uid === 'fresh')!.damage = 4;
  for (const game of [tied, opened(), opened('E35')]) for (let i = 0; i < 100; i++) {
    const value = (i + 0.5) / 100;
    assert.deepEqual(pick(game, value), pick(game, value, true));
  }
});

test('other rolls and unresolved defenses preserve exact baseline action and RNG calls', () => {
  const games = [1, 2, 3, 4, 5].map(revealed);
  for (const mark of ['scapegoat', 'knights-promise', 'guard', 'spotlight', 'false-promise'] as const) {
    const game = revealed(6);
    game.units.find(unit => unit.card.uid === 'fresh')!.printed = { [mark]: 1 };
    games.push(game);
  }
  games.push(applyAction(opened('E20', 'E23'), { type: 'roll-chain' }, () => 5.5 / 6));
  for (const id of ['E10', 'E14', 'E17'] as const) {
    const game = revealed(6);
    game.units.find(unit => unit.card.uid === 'fresh')!.equipment = { uid: 'unsupported', id };
    games.push(game);
  }
  const multipleChains = revealed(6);
  multipleChains.units.find(unit => unit.card.uid === 'source')!.extraEquipment = [{ uid: 'other-chain', id: 'E35' }];
  multipleChains.chain!.gear = 'E35';
  games.push(multipleChains);
  for (const game of games) for (let i = 0; i < 1000; i++) {
    const value = (i + 0.5) / 1000;
    assert.deepEqual(pick(game, value), pick(game, value, true), `roll ${game.chain?.nextRoll}, sample ${value}`);
  }
});
