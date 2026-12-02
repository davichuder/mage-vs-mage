import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { LAB_PRESETS, batchAttempts, planBatch, seededRng, simulateMatch, summarizeBot } from '../src/game/simulation.ts';
import { createGame, createLiveGame, applyAction } from '../src/game/engine.ts';

const policies = ['easy', 'easy-guided', 'medium', 'hard', 'very-hard'];
assert.deepEqual(LAB_PRESETS, [
  { gamesPerPair: 30, margin: 17.9 }, { gamesPerPair: 97, margin: 10 },
  { gamesPerPair: 385, margin: 5 }, { gamesPerPair: 9604, margin: 1 },
]);
for (const { gamesPerPair: n } of LAB_PRESETS) {
  assert.equal(batchAttempts({ gamesPerPair: n, seed: 0xffffffff }), 25 * n);
}
for (const n of [30, 97, 385]) {
  for (const [live, create] of [[false, createGame], [true, createLiveGame]]) {
    const jobs = planBatch({ gamesPerPair: n, seed: 0xffffffff }, live);
    assert.equal(jobs.length, 25 * n);
    const counts = new Map();
    for (const job of jobs) {
      const game = create('bot', seededRng(job.seed), job.bots);
      const key = [job.bots[game.active], job.bots[1 - game.active]].join('/');
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    assert.equal(counts.size, 25);
    for (const a of policies) for (const b of policies) assert.equal(counts.get(`${a}/${b}`), n);
  }
}

const records = [];
for (const job of planBatch({ gamesPerPair: 30, seed: 1, bots: ['easy', 'easy'] })) {
  const record = await simulateMatch(job, { yieldEvery: 10000 });
  assert.equal(record.status, 'completed');
  records.push(record);
}
const pooled = summarizeBot(records, 'easy');
assert.equal(pooled.completed, 60);
assert.equal(pooled.wins, 30);
assert.equal(pooled.winRate, 0.5);
const starters = summarizeBot(records, 'easy', { starts: true });
assert.equal(starters.completed, 30);
assert.equal(starters.wins, 17);

const zero = structuredClone(records[0]);
zero.snapshot.players.forEach(player => { player.turns = 0; });
assert.equal(summarizeBot([zero], 'easy').cardActions.per10Turns.spells.count, 0);
zero.snapshot.players.forEach(player => { delete player.cardActions; });
assert.equal(summarizeBot([zero], 'easy').cardActions.spells.mean, null);

for (const mode of ['bot', 'hotseat']) {
  const game = createGame(mode, seededRng(2), ['easy', 'medium']);
  const hash = () => createHash('sha256').update(JSON.stringify(game)).digest('hex');
  const before = hash();
  let rngCalls = 0;
  assert.throws(() => applyAction(game, { type: 'play', card: 'missing' }, () => {
    rngCalls++;
    return 0.5;
  }), { message: 'Acci\u00f3n no disponible en este momento.' });
  assert.equal(hash(), before);
  assert.equal(rngCalls, 0);
}
