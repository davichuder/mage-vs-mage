import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { planBatch, seededRng, simulateMatch, summarizeBot } from '../src/game/simulation.ts';
import { createGame, applyAction } from '../src/game/engine.ts';

for (const n of [30, 96, 384]) {
  const jobs = planBatch({ gamesPerPair: n, seed: 0xffffffff });
  assert.equal(jobs.length, 16 * n);
  const counts = new Map();
  for (const job of jobs) {
    const game = createGame('bot', seededRng(job.seed), job.bots);
    const key = [job.bots[game.active], job.bots[1 - game.active]].join('/');
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  assert.equal(counts.size, 16);
  assert.ok([...counts.values()].every(count => count === n));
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
