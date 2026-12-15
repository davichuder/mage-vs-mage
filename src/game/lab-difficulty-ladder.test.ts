import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BOT_DIFFICULTIES, chooseBotAction } from './bots.ts';
import * as simulation from './simulation.ts';
import { createGame, makeUnit } from './engine.ts';
import { chartSVG } from './lab-data.ts';
import { labRevision, supportsLabRevision } from './lab-storage.ts';

test('five ordered levels and precision presets plan all ordered starter cells', () => {
  assert.deepEqual(BOT_DIFFICULTIES.map(({ id, label }) => [id, label]), [['easy', 'Muy fácil'], ['easy-guided', 'Fácil'], ['medium', 'Medio'], ['hard', 'Difícil'], ['very-hard', 'Muy difícil']]);
  for (const n of [30, 97, 385, 9604] as const) {
    assert.equal(simulation.batchAttempts({ gamesPerPair: n, seed: 7 }), n * 25);
    assert.equal(simulation.batchAttempts({ gamesPerPair: n, seed: 7, bots: ['easy', 'medium'] }), n * 2);
    assert.equal(simulation.batchAttempts({ gamesPerPair: n, seed: 7, bots: ['easy', 'easy'] }), n);
  }
  const jobs = simulation.planBatch({ gamesPerPair: 30, seed: 7 });
  assert.equal(jobs.length, 750);
  assert.equal(new Set(jobs.map(job => [...job.bots].sort().join(':'))).size, 15);
  assert.deepEqual(simulation.planBatch({ gamesPerPair: 30, seed: 7 }), jobs);
});

test('guided policy uses Medium below the threshold and Very Easy at the threshold', () => {
  for (const [phase, threshold] of [['combat', 0.72], ['deploy', 0.32]] as const) {
    const game = createGame('bot', simulation.seededRng(2714));
    game.phase = phase;
    game.active = 0;
    const player = game.players[0];
    player.turns = 3;
    player.matter = player.focus = 5;
    player.hand = [{ uid: 'summon', id: 'C01' }];
    game.units = phase === 'combat' ? [
      makeUnit({ uid: 'attacker', id: 'C02' }, 0, 7, 0),
      makeUnit({ uid: 'target', id: 'C01' }, 1, 6, 0),
    ] : [];
    const roll = Array.from({ length: 20 }, (_, i) => i / 20).find(value =>
      JSON.stringify(chooseBotAction(game, 'easy', () => value)) !== JSON.stringify(chooseBotAction(game, 'medium', () => value)));
    assert.notEqual(roll, undefined, `${phase} fixture must distinguish the two policies`);
    for (const [selector, expected] of [[threshold - 0.001, 'medium'], [threshold, 'easy']] as const) {
      let calls = 0;
      const action = chooseBotAction(game, 'easy-guided', () => calls++ === 0 ? selector : roll!);
      assert.deepEqual(action, chooseBotAction(game, expected, () => roll!));
    }
  }
});

test('current revision excludes prior checkpoint and large histogram renders', () => {
  assert.equal(labRevision, 10);
  assert.equal(supportsLabRevision(6), false);
  assert.equal(supportsLabRevision(labRevision), true);
  assert.match(chartSVG('histogram', Array(240100).fill(1), Array(240100).fill(2), ['A', 'B'], 'turnos'), /<svg/);
});

test('match worker uses simulator opening opt-in across its message boundary', async () => {
  const job = { index: 0, seed: 3, bots: ['easy', 'medium'] as ['easy', 'medium'] };
  let finish!: (value: any) => void;
  const done = new Promise<any>(resolve => { finish = resolve; });
  const scope: any = { postMessage(message: any) { if (message.type !== 'progress') finish(message); } };
  Object.defineProperty(globalThis, 'self', { value: scope, configurable: true });
  await import('./lab-match.worker.ts');
  scope.onmessage({ data: { type: 'match', job, revision: labRevision } });
  const message = await done;
  assert.equal(message.type, 'result');
  assert.deepEqual(message.record, await simulation.simulateMatch(job, { openingBonus: true, liveDeck: true, yieldEvery: 64 }));
});
