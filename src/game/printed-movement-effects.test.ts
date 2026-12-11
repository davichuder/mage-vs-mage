import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, legalActions, applyAction } from './engine.ts';
import { makeDeck } from './cards.ts';
import { mediumObservation } from './bots.ts';
import { simulateMatch } from './simulation.ts';
import type { CardId } from './cards.ts';

const rng = (() => { let n = 0; return () => n++ % 2 ? 0 : 0.9; })();

function combat(attacker: 'N01' | 'N55', defender: 'M01' | 'C01') {
  let game = createGame('hotseat', rng, undefined, [attacker, defender]);
  game.active = 0;
  game.phase = 'deploy';
  game.players[0].matter = game.players[0].focus = 20;
  const first = game.players[0].hand.find(card => card.id === attacker)!;
  game = applyAction(game, legalActions(game).find(action => action.type === 'play' && action.card === first.uid && action.cell === 6)!, rng);
  game.active = 1;
  game.phase = 'deploy';
  game.players[1].matter = game.players[1].focus = 20;
  const second = game.players[1].hand.find(card => card.id === defender)!;
  game = applyAction(game, legalActions(game).find(action => action.type === 'play' && action.card === second.uid && action.cell === 12)!, rng);
  game.active = 0;
  game.players[0].turns++;
  game.phase = 'combat';
  return game;
}

test('printed effects trigger on 4 and 5, but not 3 or critical 6', () => {
  for (const roll of [3, 4, 5, 6]) {
    const game = combat('N01', 'M01');
    const attack = legalActions(game).find(action => action.type === 'attack' && action.target === '1-M01-0')!;
    const next = applyAction(game, attack, () => (roll - 1) / 6);
    assert.deepEqual(legalActions(next).filter(action => action.type === 'effect').map(action => action.effect), roll === 4 || roll === 5 ? ['anchor'] : []);
  }
});

test('Anclaje limits Astral to a single normal step next maneuver', () => {
  let game = combat('N01', 'M01');
  game = applyAction(game, legalActions(game).find(action => action.type === 'attack' && action.target === '1-M01-0')!, () => 0.5);
  game = applyAction(game, legalActions(game).find(action => action.effect === 'anchor')!, rng);
  game.active = 1;
  game.players[1].turns++;
  game.phase = 'move';
  const moves = legalActions(game).filter(action => action.type === 'move' && action.unit === '1-M01-0');
  assert.ok(moves.length > 0);
  assert.ok(moves.every(action => action.path?.length === 1 && Math.abs(action.cell! - 12) <= 6));
});

test('Sobreestimulación applies after a lethal hit and increases next normal movement', () => {
  let game = combat('N55', 'M01');
  game = applyAction(game, legalActions(game).find(action => action.type === 'attack' && action.target === '1-M01-0')!, () => 0.5);
  assert.ok(!game.units.some(unit => unit.card.uid === '1-M01-0'));
  game = applyAction(game, legalActions(game).find(action => action.effect === 'overstimulate')!, rng);
  game.players[0].turns++;
  game.units.find(unit => unit.card.uid === '0-N55-0')!.attacked = false;
  game.phase = 'move';
  assert.ok(legalActions(game).some(action => action.type === 'move' && action.unit === '0-N55-0' && action.path?.length === 2));
});

test('explicit recipes reject unsupported inventory cards', () => {
  for (const id of ['N999', 'C999', 'S01', 'toString']) {
    assert.throws(() => createGame('hotseat', rng, undefined, [id] as never), { message: `Unsupported card: ${id}` });
  }
  const legacy = createGame('hotseat', rng, undefined, ['E05']);
  for (const player of legacy.players) assert.deepEqual([...player.hand, ...player.deck].map(card => card.id), ['E05']);
  const recipe: CardId[] = ['E05', 'C07', 'C08'];
  const game = createGame('hotseat', rng, undefined, recipe);
  for (const player of game.players) assert.deepEqual([...player.hand, ...player.deck].map(card => card.id).sort(), [...recipe].sort());
});

test('legacy ordered recipe preserves occurrence IDs and default deck size', () => {
  assert.deepEqual(makeDeck(0, ['C01', 'M01', 'C01']).map(card => card.uid), ['0-C01-0', '0-M01-0', '0-C01-1']);
  assert.equal(makeDeck(0).length, 30);
});

test('movement status expires at the end of the affected own turn', () => {
  let game = combat('N01', 'M01');
  game = applyAction(game, legalActions(game).find(action => action.type === 'attack' && action.target === '1-M01-0')!, () => 0.5);
  game = applyAction(game, legalActions(game).find(action => action.effect === 'anchor')!, rng);
  game.active = 1;
  game.players[1].turns++;
  game.phase = 'combat';
  game = applyAction(game, { type: 'end' }, rng);
  assert.equal(game.units.find(unit => unit.card.uid === '1-M01-0')!.printed, undefined);
});

test('bots see only supported public movement timers in a detached observation', () => {
  let game = combat('N01', 'M01');
  game = applyAction(game, legalActions(game).find(action => action.type === 'attack' && action.target === '1-M01-0')!, () => 0.5);
  game = applyAction(game, legalActions(game).find(action => action.effect === 'anchor')!, rng);
  const defender = game.units.find(unit => unit.card.uid === '1-M01-0')!;
  Object.assign(defender.printed!, { futurePrivateField: 'hidden' });
  const observed = mediumObservation(game).units.find(unit => unit.card.uid === defender.card.uid)!;
  const until = game.players[defender.owner].turns + 1;
  assert.deepEqual(observed.printed, { anchor: until });
  observed.printed!.anchor = 999;
  assert.equal(defender.printed!.anchor, until);
});

test('explicit movement recipes reach simulator statistics and validate inventory IDs', async () => {
  const job = { index: 0, seed: 73, bots: ['hard', 'very-hard'] as ['hard', 'very-hard'] };
  const recipe = Array.from({ length: 30 }, (_, i): CardId => i % 2 ? 'N11' : 'N01');
  const record = await simulateMatch(job, { recipe, maxActions: 220, yieldEvery: 220 });
  assert.ok(record.status === 'completed' || record.status === 'limited');
  assert.ok(record.snapshot);
  for (const player of record.snapshot.players) {
    const actions = player.cardActions;
    assert.ok(actions);
    assert.ok((actions.plays.N01 ?? 0) > 0);
    assert.ok((actions.plays.N11 ?? 0) > 0);
    assert.equal(actions.spells, 0);
    assert.equal(actions.equipment, 0);
  }
  const supported = await simulateMatch(job, { recipe: ['N01', 'C07', 'C08', 'N11'], maxActions: 1 });
  assert.ok(supported.snapshot);
  await assert.rejects(simulateMatch(job, { recipe: ['N01', 'C999' as CardId, 'N11'] }),
    { message: 'Unsupported card: C999' });
});
