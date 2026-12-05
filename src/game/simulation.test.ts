import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planBatch, seededRng, simulateMatch, summarizeBot } from './simulation.ts';
import type { MatchRecord } from './simulation.ts';
import { createGame, decisionOwner } from './engine.ts';
import { chooseBotAction } from './bots.ts';
import { CARDS } from './cards.ts';
import { createMatchStats, matchSnapshot } from './statistics.ts';

test('30/97/385 attempts cover all ordered starters including mirrors with paired seeds', () => {
  for (const gamesPerPair of [30, 97, 385] as const) {
    const jobs = planBatch({ gamesPerPair, seed: 42 });
    assert.equal(jobs.length, gamesPerPair * 25);
    const groups = new Map<string, typeof jobs>();
    for (const job of jobs) {
      const key = [...job.bots].sort().join(':');
      groups.set(key, [...(groups.get(key) ?? []), job]);
    }
    assert.equal(groups.size, 15);
    for (const group of groups.values()) {
      const mirror = group[0].bots[0] === group[0].bots[1];
      assert.equal(group.length, gamesPerPair * (mirror ? 1 : 2));
      if (!mirror) for (let i = 0; i < group.length; i += 2) {
        assert.equal(group[i].seed, group[i + 1].seed);
        assert.deepEqual(group[i].bots, [...group[i + 1].bots].reverse());
        const first = createGame('bot', seededRng(group[i].seed), group[i].bots).active;
        assert.notEqual(group[i].bots[first], group[i + 1].bots[first]);
      }
    }
    assert.deepEqual(planBatch({ gamesPerPair, seed: 42 }), jobs);
  }
  assert.equal(planBatch({ gamesPerPair: 30, seed: 0, bots: ['easy', 'medium'] }).length, 60);
  assert.equal(planBatch({ gamesPerPair: 30, seed: 0, bots: ['easy', 'easy'] }).length, 30);
  assert.throws(() => planBatch({ gamesPerPair: 31 as 30, seed: 0 }), /batch size/);
  assert.throws(() => planBatch({ gamesPerPair: 30, seed: NaN }), /seed/);
});

test('real seeded games reproduce, use the selected bots and retain partial failures/cancellation', async () => {
  const job = planBatch({ gamesPerPair: 30, seed: 7, bots: ['easy', 'medium'] })[0];
  const first = await simulateMatch(job);
  const again = await simulateMatch(job);
  assert.equal(first.status, 'completed');
  assert.deepEqual(again, first);
  assert.ok(first.snapshot!.actions > 0);
  assert.ok(first.snapshot!.turns > 0);
  assert.ok(first.snapshot!.winner === 0 || first.snapshot!.winner === 1);
  const limited = await simulateMatch(job, { maxActions: 1 });
  assert.equal(limited.status, 'limited');
  assert.equal(limited.snapshot!.actions, 1);
  let progress = 0;
  const cancelled = await simulateMatch(job, { yieldEvery: 1, onProgress: () => progress++, shouldCancel: () => progress >= 2 });
  assert.equal(cancelled.status, 'cancelled');
  assert.equal(cancelled.snapshot!.actions, 2);
  const failed = await simulateMatch(job, { chooseAction: () => { throw new Error('probe failure'); } });
  assert.equal(failed.status, 'failed');
  assert.match(failed.error!, /probe failure/);
  assert.equal(failed.snapshot!.actions, 0);
});

test('real easy versus medium and easy mirror attempts retain the rolled starter', async () => {
  for (const bots of [['easy', 'medium'], ['easy', 'easy']] as const) {
    const job = planBatch({ gamesPerPair: 30, seed: 21, bots: [...bots] })[0];
    const expected = createGame('bot', seededRng(job.seed), job.bots).active;
    const result = await simulateMatch(job);
    assert.equal(result.status, 'completed');
    assert.equal(result.snapshot?.first, expected);
  }
});

test('automatic cleanup does not consume choices, action budget or progress', async () => {
  const job = planBatch({ gamesPerPair: 30, seed: 9, bots: ['easy', 'medium'] })[0];
  const phases: string[] = [], progress: number[] = [];
  const result = await simulateMatch(job, { maxActions: 40, yieldEvery: 1,
    onProgress: snapshot => progress.push(snapshot.actions),
    chooseAction(game, bot, rng) {
      phases.push(game.phase);
      assert.ok(game.phase !== 'discard' || game.pending || game.players[game.active].hand.length > 7);
      return chooseBotAction(game, bot, rng);
    },
  });
  assert.equal(result.status, 'limited');
  assert.equal(result.snapshot!.actions, 40);
  assert.equal(phases.length, 40);
  assert.ok(phases.includes('end-turn'));
  assert.deepEqual(progress, Array.from({ length: 40 }, (_, index) => index + 1));
});

test('real game action observations agree with selected committed actions', async () => {
  const job = planBatch({ gamesPerPair: 30, seed: 9, bots: ['easy', 'medium'] })[0];
  const counts = [0, 0];
  const result = await simulateMatch(job, { chooseAction(game, bot, rng) {
    const action = chooseBotAction(game, bot, rng);
    const owner = decisionOwner(game);
    if (action?.type === 'play') {
      const card = game.players[owner].hand.find(item => item.uid === action.card)!;
      if (CARDS[card.id].kind === 'spell') counts[owner]++;
    }
    return action;
  } });
  assert.equal(result.status, 'completed');
  assert.deepEqual(result.snapshot!.players.map(player => player.cardActions!.spells), counts);
  assert.ok(counts[0] + counts[1] > 0);
});

function record(index: number, winner: 0 | 1, first: 0 | 1 = 0, status: MatchRecord['status'] = 'completed'): MatchRecord {
  const game = createGame('bot');
  game.winner = winner; game.phase = 'finished'; game.turn = index + 1;
  const stats = createMatchStats(game); stats.first = first;
  stats.summoned = [index + 1, index + 2]; stats.destroyed = [index, index + 1];
  return { index, seed: index, bots: ['easy', 'medium'], status, snapshot: matchSnapshot(game, stats) };
}

test('aggregates distinguish side and initiative, exclude failures and track chronological streaks/evolution', () => {
  const records = [record(0, 0), record(1, 0, 1), record(2, 1), record(3, 0, 0, 'failed'), record(4, 0)];
  const result = summarizeBot(records, 'easy');
  assert.equal(result.completed, 4);
  assert.equal(result.wins, 3);
  assert.equal(result.losses, 1);
  assert.equal(result.winRate, 0.75);
  assert.equal(result.failed, 1);
  assert.equal(result.maxWinStreak, 2);
  assert.equal(result.maxLossStreak, 1);
  assert.deepEqual(result.currentStreak, { kind: 'win', count: 1 });
  assert.deepEqual(result.turns, { count: 4, min: 1, max: 5, mean: 2.75, median: 2.5,
    std: Math.sqrt(2.1875), q1: 1.75, q3: 3.5, iqr: 1.75 });
  assert.equal(result.summoned.mean, 2.75);
  assert.equal(result.destroyed.mean, 1.75);
  assert.equal(result.health.count, 4);
  assert.deepEqual(result.evolution.map(point => point.winRate), [1, 1, 2 / 3, 0.75]);
  assert.equal(summarizeBot(records, 'easy', { starts: false }).completed, 1);
  assert.equal(summarizeBot(records, 'easy', { side: 1 }).completed, 0);
  assert.equal(summarizeBot(records, 'easy', { side: 0, starts: true, opponent: 'medium' }).completed, 3);
  assert.equal(summarizeBot([], 'easy').winRate, null);
  assert.equal(summarizeBot([], 'easy').turns.mean, null);
  assert.equal(summarizeBot([record(0, 0), record(1, 0, 0, 'limited'), record(2, 0)], 'easy').maxWinStreak, 1);
});

test('streak distributions count observed runs, including the current prefix, within joint filters', () => {
  const empty = { count: 0, min: null, max: null, mean: null, median: null, std: null, q1: null, q3: null, iqr: null };
  const one = { count: 1, min: 1, max: 1, mean: 1, median: 1, std: 0, q1: 1, q3: 1, iqr: 0 };
  const records = [record(0, 0), record(1, 0), record(2, 1), record(3, 0, 0, 'failed'), record(4, 0)];
  const summary = summarizeBot([...records].reverse(), 'easy', { opponent: 'medium', side: 0, starts: true });
  assert.deepEqual(summary.winStreaks, { count: 2, min: 1, max: 2, mean: 1.5, median: 1.5, std: 0.5, q1: 1.25, q3: 1.75, iqr: 0.5 });
  assert.deepEqual(summary.lossStreaks, one);
  assert.deepEqual(summarizeBot(records, 'easy', { opponent: 'medium', side: 0, starts: true }).winStreaks, summary.winStreaks);
  assert.deepEqual(summarizeBot(records, 'easy', { opponent: 'medium', side: 1, starts: true }).winStreaks, empty);
  const prefix = summarizeBot([record(0, 0), record(1, 0), record(2, 0)], 'easy');
  assert.deepEqual(prefix.winStreaks, { count: 1, min: 3, max: 3, mean: 3, median: 3, std: 0, q1: 3, q3: 3, iqr: 0 });
  assert.deepEqual(prefix.lossStreaks, empty);
  for (const status of ['failed', 'limited', 'cancelled'] as const) {
    const split = summarizeBot([record(0, 0), record(1, 0), record(2, 0, 0, status), record(3, 0), record(4, 0)], 'easy');
    assert.deepEqual(split.winStreaks, { count: 2, min: 2, max: 2, mean: 2, median: 2, std: 0, q1: 2, q3: 2, iqr: 0 });
    assert.deepEqual(split.lossStreaks, empty);
    assert.deepEqual(split.currentStreak, { kind: 'win', count: 2 });
    assert.equal(split.maxWinStreak, 2);
  }
});

test('mirror streaks use one result per game without changing pooled win totals', () => {
  const records = [record(0, 0), record(1, 1, 1), record(2, 0, 0, 'failed'), record(3, 0)];
  for (const game of records) game.bots = ['easy', 'easy'];
  const pooled = summarizeBot(records, 'easy', { opponent: 'easy' });
  assert.equal(pooled.completed, 6);
  assert.equal(pooled.wins, 3);
  assert.equal(pooled.winRate, 0.5);
  assert.equal(pooled.winStreaks.count, 0);
  assert.equal(pooled.lossStreaks.count, 0);
  assert.deepEqual(pooled.currentStreak, { kind: null, count: 0 });
  const starters = summarizeBot(records, 'easy', { starts: true });
  const responders = summarizeBot(records, 'easy', { starts: false });
  assert.equal(starters.maxWinStreak, 2);
  assert.deepEqual(starters.currentStreak, { kind: 'win', count: 1 });
  assert.equal(responders.maxLossStreak, 2);
  assert.deepEqual(responders.currentStreak, { kind: 'loss', count: 1 });
  assert.equal(summarizeBot(records, 'easy', { side: 0 }).maxWinStreak, 1);
  const rival = record(4, 0);
  assert.deepEqual(summarizeBot([...records, rival], 'easy', { opponent: 'medium' }), summarizeBot([rival], 'easy', { opponent: 'medium' }));
});

test('pooled mirrors break runs without erasing other matchup streaks', () => {
  const south = ['easy', 'medium'] as const;
  const north = ['hard', 'easy'] as const;
  const mirror = ['easy', 'easy'] as const;
  const duel = (index: number, bots: Readonly<MatchRecord['bots']>, winner: 0 | 1): MatchRecord =>
    ({ ...record(index, winner), bots: [...bots] });
  const failed = { ...duel(2, mirror, 0), status: 'failed' as const, snapshot: undefined };
  const completed = duel(5, mirror, 1);
  const records = [
    duel(0, south, 0), duel(1, north, 1), failed,
    duel(3, north, 1), duel(4, south, 0), completed,
    duel(6, south, 0), duel(7, north, 1), duel(8, north, 0), duel(9, south, 1),
  ].reverse();
  const summary = summarizeBot(records, 'easy');
  assert.deepEqual([summary.completed, summary.wins, summary.losses, summary.failed], [10, 7, 3, 2]);
  assert.deepEqual([summary.maxWinStreak, summary.maxLossStreak], [2, 2]);
  assert.deepEqual([summary.winStreaks.count, summary.winStreaks.min, summary.winStreaks.max], [3, 2, 2]);
  assert.deepEqual([summary.lossStreaks.count, summary.lossStreaks.max], [1, 2]);
  assert.deepEqual(summary.currentStreak, { kind: 'loss', count: 2 });

  for (const separator of [failed, completed]) {
    assert.equal(summarizeBot(records.filter(game => game !== separator), 'easy').maxWinStreak, 4);
    const trailing = summarizeBot([...records, { ...separator, index: 10 }], 'easy');
    assert.deepEqual(trailing.currentStreak, { kind: null, count: 0 });
    assert.deepEqual(trailing.winStreaks, summary.winStreaks);
    assert.deepEqual(trailing.lossStreaks, summary.lossStreaks);
  }
});

test('action distributions use completed owner observations, own turns and mirror starter filters', () => {
  const one = record(0, 0);
  one.bots = ['easy', 'easy'];
  one.snapshot!.players[0].turns = 5;
  one.snapshot!.players[1].turns = 0;
  one.snapshot!.players[0].cardActions = { spells: 2, equipment: 1, scraps: 3, discards: 4, plays: { C04: 2, C01: 3, H02: 1 } };
  one.snapshot!.players[1].cardActions = { spells: 1, equipment: 0, scraps: 0, discards: 0, plays: { C04: 1 } };
  const failed = structuredClone(one); failed.index = 1; failed.status = 'failed';
  const summary = summarizeBot([one, failed], 'easy', { opponent: 'easy' });
  assert.equal(summary.cardActions.spells.count, 2);
  assert.equal(summary.cardActions.spells.mean, 1.5);
  assert.equal(summary.cardActions.per10Turns.spells.count, 1);
  assert.equal(summary.cardActions.per10Turns.spells.mean, 4);
  assert.equal(summary.cardActions.equipment.mean, 0.5);
  assert.equal(summary.cardActions.scraps.mean, 1.5);
  assert.equal(summary.cardActions.discards.mean, 2);
  assert.equal(summary.cardActions.per10Turns.equipment.mean, 2);
  assert.equal(summary.cardActions.per10Turns.scraps.mean, 6);
  assert.equal(summary.cardActions.per10Turns.discards.mean, 8);
  assert.deepEqual(summary.cardActions.top.spell, [{ id: 'C04', count: 3 }]);
  assert.equal(summary.cardActions.observations, 2);
  assert.equal(summarizeBot([one], 'easy', { starts: false }).cardActions.spells.mean, 1);
  const unknown = structuredClone(one); delete unknown.snapshot!.players[0].cardActions;
  assert.equal(summarizeBot([unknown], 'easy', { starts: true }).cardActions.spells.count, 0);
  one.snapshot!.players[0].cardActions!.plays = { C01: 2, C02: 1, C03: 1, M01: 1, M02: 1, H01: 1 };
  assert.deepEqual(summarizeBot([one], 'easy', { starts: true }).cardActions.top.creature.map(item => item.id), ['C01', 'C02', 'C03', 'H01', 'M01']);
});
