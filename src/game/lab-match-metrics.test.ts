import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyAction, checkVictory, createGame, decisionOwner, legalActions, makeUnit } from './engine.ts';
import { chooseBotAction } from './bots.ts';
import { readLab, labRevision, supportsLabRevision } from './lab-storage.ts';
import { createMatchObserver, createMatchStats, matchSnapshot, trackTransition } from './statistics.ts';
import { seededRng, simulateMatch } from './simulation.ts';

function fixture() {
  const game = createGame('bot', seededRng(3));
  game.active = 0; game.turn = 7; game.phase = 'combat';
  game.players[0].turns = 2; game.players[1].turns = 2;
  game.units = [makeUnit({ id: 'C01', uid: 'attacker' }, 0, 18, 0)];
  return game;
}

test('observes actual opposing mage damage without changing routing or RNG', () => {
  const game = fixture();
  const stats = createMatchStats(game);
  assert.equal(matchSnapshot(game, stats).telemetry, undefined);
  const action = legalActions(game).find(a => a.type === 'attack' && a.target === 'mage-1')!;
  assert.ok(action);
  let plainCalls = 0, observedCalls = 0;
  const plain = applyAction(game, action, () => { plainCalls++; return 0; });
  const observed = applyAction(game, action, () => { observedCalls++; return 0; }, createMatchObserver(stats));
  assert.deepEqual(observed, plain);
  assert.equal(observedCalls, plainCalls);
  assert.deepEqual(matchSnapshot(observed, stats).telemetry!.firstDamageTurn, [7, null]);
});

test('end-turn samples after doomed removal and before rival start effects', () => {
  const game = fixture(); game.phase = 'end-turn';
  game.units.push(makeUnit({ id: 'C01', uid: 'doomed' }, 0, 19, 0));
  game.units[1].printed = { doomed: game.players[0].turns };
  game.players[1].deck = []; game.players[1].sanity = 1;
  const stats = createMatchStats(game);
  const after = applyAction(game, { type: 'end' }, () => 0, createMatchObserver(stats));
  assert.equal(after.phase, 'finished');
  assert.deepEqual(matchSnapshot(after, stats).telemetry!.firstDamageTurn, [null, null]);
  assert.deepEqual(matchSnapshot(after, stats).telemetry!.presence, [{ sum: 1, samples: 1 }, { sum: 0, samples: 0 }]);
  assert.equal(matchSnapshot(after, stats).telemetry!.winReason, 'sanity');
});

test('damage attribution excludes resource loss and empty-deck depletion but includes enemy spells and delirium', () => {
  let game = fixture(); game.phase = 'deploy'; game.units = [];
  game.players[0].matter = 10; game.players[0].focus = 10;
  game.players[0].hand = [{ id: 'S40', uid: 'resource' }, { id: 'S34', uid: 'damage' }];
  game.players[1].matter = 3; game.players[1].health = 1;
  const stats = createMatchStats(game), observer = createMatchObserver(stats);
  const resource = legalActions(game).find(a => a.card === 'resource')!;
  game = applyAction(game, resource, () => 0, observer);
  assert.deepEqual(stats.telemetry!.firstDamageTurn, [null, null]);
  const damage = legalActions(game).find(a => a.card === 'damage')!;
  game = applyAction(game, damage, () => 0, observer);
  assert.equal(game.players[1].health, 0);
  assert.deepEqual(stats.telemetry!.firstDamageTurn, [7, null]);
  assert.equal(matchSnapshot(game, stats).telemetry!.winReason, 'health');

  game = fixture(); game.phase = 'end-turn'; game.players[1].deck = [];
  const passive = createMatchStats(game);
  game = applyAction(game, { type: 'end' }, () => 0, createMatchObserver(passive));
  assert.deepEqual(passive.telemetry!.firstDamageTurn, [null, null]);
  game.phase = 'end-turn'; game.players[0].delirium = 1;
  game = applyAction(game, { type: 'end' }, () => 0, createMatchObserver(passive));
  assert.deepEqual(passive.telemetry!.firstDamageTurn, [null, 9]);
});

test('lethal free recast records the underlying spell damage and health win', () => {
  let game = fixture(); game.phase = 'deploy'; game.units = [];
  game.players[0].matter = 10; game.players[0].focus = 10;
  game.players[0].hand = [{ id: 'S23', uid: 'recast' }];
  game.players[0].grave = [{ id: 'S34', uid: 'underlying' }];
  game.players[1].health = 1;
  const stats = createMatchStats(game), observer = createMatchObserver(stats);
  const action = legalActions(game).find(a => a.recast === 'underlying');
  assert.ok(action);
  game = applyAction(game, action, () => 0, observer);
  const snapshot = matchSnapshot(game, stats);
  assert.equal(game.phase, 'finished');
  assert.equal(game.winner, 0);
  assert.equal(game.players[1].health, 0);
  assert.deepEqual(snapshot.telemetry!.firstDamageTurn, [7, null]);
  assert.deepEqual(snapshot.telemetry!.presence, [{ sum: 0, samples: 0 }, { sum: 0, samples: 0 }]);
  assert.equal(snapshot.telemetry!.winReason, 'health');
});

test('discard and automatic advance do not sample before doomed explosion', () => {
  let game = fixture(); game.phase = 'discard';
  game.players[0].hand = Array.from({ length: 8 }, (_, i) => ({ id: 'C01' as const, uid: `discard-${i}` }));
  const doomed = makeUnit({ id: 'C01', uid: 'doomed' }, 0, 6, 0);
  doomed.printed = { doomed: game.players[0].turns };
  doomed.equipment = { id: 'E34', uid: 'explosion' };
  const ally = makeUnit({ id: 'C01', uid: 'ally' }, 0, 7, 0); ally.damage = 4;
  const survivor = makeUnit({ id: 'C01', uid: 'survivor' }, 0, 9, 0);
  game.units = [doomed, ally, survivor];
  game.players[1].deck = []; game.players[1].sanity = 1;
  const stats = createMatchStats(game), observer = createMatchObserver(stats);
  const discard = legalActions(game).find(a => a.type === 'discard');
  assert.ok(discard);
  game = applyAction(game, discard, () => 0, observer);
  assert.equal(game.players[0].hand.length, 7);
  assert.deepEqual(stats.telemetry!.presence, [{ sum: 0, samples: 0 }, { sum: 0, samples: 0 }]);
  game = applyAction(game, { type: 'end' }, () => 0, observer);
  assert.equal(game.phase, 'end-turn');
  assert.deepEqual(stats.telemetry!.presence, [{ sum: 0, samples: 0 }, { sum: 0, samples: 0 }]);
  game = applyAction(game, { type: 'end' }, () => 0, observer);
  assert.equal(game.phase, 'finished');
  assert.equal(game.players[1].sanity, 0);
  assert.deepEqual(game.units.map(unit => unit.card.uid), ['survivor']);
  const telemetry = matchSnapshot(game, stats).telemetry!;
  assert.deepEqual(telemetry.presence, [{ sum: 1, samples: 1 }, { sum: 0, samples: 0 }]);
  assert.deepEqual(telemetry.firstDamageTurn, [null, null]);
  assert.equal(telemetry.winReason, 'sanity');
});

test('Projection counts applied damage even when destruction restores sanity first', () => {
  let game = fixture(); game.phase = 'deploy'; game.units = [];
  game.players[0].matter = 10; game.players[0].focus = 10;
  game.players[0].hand = [{ id: 'H03', uid: 'projection' }];
  game.players[1].sanity = 1;
  const target = makeUnit({ id: 'C01', uid: 'target' }, 1, 12, 0);
  target.damage = 4; target.equipment = { id: 'E22', uid: 'restore' }; game.units.push(target);
  const stats = createMatchStats(game);
  const action = legalActions(game).find(a => a.card === 'projection')!;
  assert.ok(action);
  game = applyAction(game, action, () => 0, createMatchObserver(stats));
  assert.equal(game.players[1].sanity, 0);
  assert.deepEqual(stats.telemetry!.firstDamageTurn, [7, null]);
});

test('zero applied damage is not a hit and empty board is an observed sample', () => {
  let game = fixture(); game.players[1].health = 0;
  const stats = createMatchStats(game);
  const attack = legalActions(game).find(a => a.type === 'attack' && a.target === 'mage-1')!;
  game = applyAction(game, attack, () => 0, createMatchObserver(stats));
  assert.deepEqual(stats.telemetry!.firstDamageTurn, [null, null]);
  game = fixture(); game.phase = 'end-turn'; game.units = [];
  const empty = createMatchStats(game);
  game = applyAction(game, { type: 'end' }, () => 0, createMatchObserver(empty));
  assert.deepEqual(matchSnapshot(game, empty).telemetry!.presence, [{ sum: 0, samples: 1 }, { sum: 0, samples: 0 }]);
});

test('terminal classification separates both bars from double defeat', () => {
  for (const [bars, expected] of [
    [[20, 20, 0, 0], 'both'], [[0, 10, 0, 5], 'double-defeat'], [[0, 0, 0, 0], 'double-defeat'],
  ] as const) {
    const game = fixture();
    [game.players[0].health, game.players[0].sanity, game.players[1].health, game.players[1].sanity] = bars;
    const rolls = [0.9, 0.1]; let i = 0;
    assert.equal(checkVictory(game, () => rolls[i++]), true);
    assert.equal(game.winner, 0);
    const stats = createMatchStats(game); createMatchObserver(stats);
    assert.equal(matchSnapshot(game, stats).telemetry!.winReason, expected);
  }
});

test('old and new observations survive compatible checkpoint reads', async () => {
  const old = { index: 0, snapshot: { first: 0, turns: 1, actions: 0, players: [] } };
  const game = fixture(), stats = createMatchStats(game); createMatchObserver(stats);
  const current = { index: 1, snapshot: matchSnapshot(game, stats) };
  const batch = { id: 'saved', revision: labRevision };
  const db = { transaction() { const tx: any = { objectStore() { return {
    transaction: tx, get: () => ({ result: batch }), getAll() { queueMicrotask(() => tx.oncomplete()); return { result: [old, current] }; },
  }; }, oncomplete() {} }; return tx; } };
  Object.defineProperty(globalThis, 'IDBKeyRange', { value: { upperBound: () => 0 }, configurable: true });
  const saved = await readLab(db as unknown as IDBDatabase);
  assert.equal(supportsLabRevision(saved!.batch.revision), true);
  assert.deepEqual(saved!.records, [old, current]);
  assert.equal((saved!.records[0].snapshot as any).telemetry, undefined);
  assert.deepEqual(saved!.records[1].snapshot!.telemetry!.firstDamageTurn, [null, null]);
});

test('end-turn continuation does not sample twice', () => {
  let game = fixture(); game.phase = 'end-turn'; game.players[0].matter = 2; game.players[0].focus = 2;
  game.units = [makeUnit({ id: 'H01', uid: 'doomed-hybrid' }, 0, 6, 0)];
  game.units[0].printed = { doomed: game.players[0].turns };
  const stats = createMatchStats(game), observer = createMatchObserver(stats);
  game = applyAction(game, { type: 'end' }, () => 0, observer);
  assert.equal(game.pending?.kind, 'reincarnate');
  assert.deepEqual(stats.telemetry!.presence, [{ sum: 0, samples: 1 }, { sum: 0, samples: 0 }]);
  game = applyAction(game, { type: 'reincarnate', choice: 'no' }, () => 0, observer);
  assert.deepEqual(stats.telemetry!.presence, [{ sum: 0, samples: 1 }, { sum: 0, samples: 0 }]);
});

test('seeded simulation preserves unobserved routing, snapshot projection and RNG', async () => {
  const job = { index: 0, seed: 9, bots: ['easy', 'medium'] as ['easy', 'medium'] };
  const rng = seededRng(job.seed), botRng = seededRng(job.seed ^ 0xa5a5a5a5);
  let game = createGame('bot', rng, job.bots);
  const stats = createMatchStats(game);
  while (game.phase !== 'finished') {
    if (!game.pending && game.phase === 'discard' && game.players[game.active].hand.length <= 7) {
      game = applyAction(game, { type: 'end' }, rng); continue;
    }
    const action = chooseBotAction(game, job.bots[decisionOwner(game)], botRng)!;
    const next = applyAction(game, action, rng);
    trackTransition(stats, game, next, action); game = next;
    game.log = []; game.rolls = [];
  }
  const baseline = matchSnapshot(game, stats);
  const result = await simulateMatch(job);
  const actual = result.snapshot!;
  delete baseline.telemetry; delete actual.telemetry;
  assert.deepEqual(actual, baseline);
  assert.equal(result.status, 'completed');
});

test('simulation records telemetry and interrupted turns have no samples', async () => {
  const job = { index: 0, seed: 9, bots: ['easy', 'medium'] as const };
  const limited = await simulateMatch({ ...job, bots: [...job.bots] }, { maxActions: 1 });
  assert.equal(limited.status, 'limited');
  assert.deepEqual(limited.snapshot!.telemetry!.presence, [{ sum: 0, samples: 0 }, { sum: 0, samples: 0 }]);
  assert.equal(limited.snapshot!.telemetry!.winReason, undefined);
  const completed = await simulateMatch({ ...job, bots: [...job.bots] });
  assert.equal(completed.status, 'completed');
  assert.ok(completed.snapshot!.telemetry!.presence.some(p => p.samples > 0));
  assert.ok(completed.snapshot!.telemetry!.firstDamageTurn.some(turn => turn !== null));
  assert.ok(completed.snapshot!.telemetry!.winReason);
});
