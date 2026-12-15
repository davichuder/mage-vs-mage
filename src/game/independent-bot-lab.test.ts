import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseBotAction } from './bots.ts';
import { decisionOwner } from './engine.ts';
import { botForDecision, visibleHand } from './spectator.ts';
import { describe } from './statistics.ts';
import { planBatch, simulateMatch, summarizeBot } from './simulation.ts';
import type { MatchJob, MatchRecord } from './simulation.ts';
import { beginSession, receive, requestCancel } from './batch-session.ts';
import { originalDeck } from '../../tests/original-deck.fixture.ts';
import { historicalReplay } from '../../tests/printed-prices.fixture.ts';

test('independent S2: totals, reproducibility, swapped sides and rejection', () => {
  for (const n of [30, 97, 385] as const) {
    const config = { gamesPerPair: n, seed: 4294967295 };
    const jobs = planBatch(config);
    assert.equal(jobs.length, n * 25);
    assert.deepEqual(jobs, planBatch(config));
    for (let i = 0; i < jobs.length; i += 25) {
      const round = jobs.slice(i, i + 25);
      assert.equal(round.filter(job => job.bots[0] === job.bots[1]).length, 5);
      for (const job of round.filter(job => job.bots[0] !== job.bots[1])) {
        assert.ok(round.some(other => other.seed === job.seed && other.bots[0] === job.bots[1] && other.bots[1] === job.bots[0]));
      }
    }
  }
  assert.throws(() => planBatch({ gamesPerPair: 30, seed: -1 }), { message: 'Invalid seed' });
});

test('simulation uses the supplied recipe for both players', async () => {
  const recipe = originalDeck.filter(id => id !== 'C01');
  const job: MatchJob = { index: 0, seed: 9, bots: ['easy', 'medium'] };
  const observed: string[][] = [];
  const result = await simulateMatch(job, {
    recipe,
    maxActions: 1,
    chooseAction(game, bot, rng) {
      observed.push(...game.players.map(player => [...player.hand, ...player.deck].map(card => card.id).sort()));
      return chooseBotAction(game, bot, rng);
    },
  });
  assert.equal(result.status, 'limited');
  const expected = [...recipe].sort();
  assert.deepEqual(observed, [expected, expected]);
});

test('independent S1/S4/S5/S6: actual dispatch, statistics and non-results', async () => {
  const job: MatchJob = { index: 0, seed: 9, bots: ['easy', 'medium'] };
  let reactions = 0;
  const result = await simulateMatch(job, {
    chooseAction(game, bot, rng) {
      const owner = decisionOwner(game);
      assert.equal(bot, job.bots[owner]);
      assert.equal(botForDecision(game, job.bots, true), bot);
      assert.equal(visibleHand(game, 0, true), undefined);
      if (owner !== game.active) reactions++;
      return chooseBotAction(game, bot, rng);
    },
  });
  assert.ok(reactions > 0);
  assert.equal(result.status, 'completed');
  assert.deepEqual(result, await simulateMatch(job));
  for (const [options, status] of [
    [{ maxActions: 1 }, 'limited'],
    [{ shouldCancel: () => true }, 'cancelled'],
    [{ chooseAction: () => undefined }, 'failed'],
  ] as const) {
    const record = await simulateMatch(job, options);
    assert.equal(record.status, status);
    const summary = summarizeBot([record], 'easy');
    assert.equal(summary.completed, 0);
    assert.equal(summary.losses, 0);
    assert.equal(summary.winRate, null);
  }
});

test('historical bot-lab quantitative snapshot', async () => {
  if (!historicalReplay(import.meta.url, 'historical bot-lab quantitative snapshot')) return;
  const job: MatchJob = { index: 0, seed: 9, bots: ['easy', 'medium'] };
  const result = await simulateMatch(job);
  assert.equal(result.status, 'completed');
  assert.equal(result.snapshot!.turns, 28);
  assert.equal(result.snapshot!.actions, 258);
  assert.deepEqual(result.snapshot!.players.map(p => p.summoned), [7, 8]);
  assert.deepEqual(result.snapshot!.players.map(p => p.destroyed), [7, 1]);
});

test('independent S3/S4/S7: joint filters, distributions and stale cancellation', () => {
  assert.equal(describe([]).mean, null);
  assert.equal(describe([4]).std, 0);
  const d = describe([1, 2, 3, 4]);
  assert.equal(d.std, Math.sqrt(1.25));
  assert.equal(d.iqr, 1.5);
  const player = { name: 'Probe', turns: 3, health: 20, sanity: 20, summoned: 1, destroyed: 0 };
  const record: MatchRecord = {
    index: 0, seed: 1, bots: ['easy', 'medium'], status: 'completed',
    snapshot: { first: 0, winner: 0, turns: 5, actions: 10, players: [player, player] },
  };
  assert.equal(summarizeBot([record], 'easy', { opponent: 'medium', side: 0, starts: true }).wins, 1);
  assert.equal(summarizeBot([record], 'easy', { starts: false }).completed, 0);
  let state = requestCancel(beginSession(1, 30));
  state = receive(state, 1, { type: 'result', record });
  state = receive(state, 1, { type: 'done' });
  assert.equal(state.records.length, 1);
  assert.equal(receive(state, 1, { type: 'result', record }), state);
  const restarted = beginSession(2, 30);
  assert.equal(receive(restarted, 1, { type: 'result', record }), restarted);
});
