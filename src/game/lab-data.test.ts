import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matrixCell, observations, chartSVG, orientPair } from './lab-data.ts';
import { BOT_DIFFICULTIES } from './bots.ts';
import type { BotDifficulty } from './bots.ts';
import { createGame } from './engine.ts';
import { createMatchStats, matchSnapshot } from './statistics.ts';
import type { MatchRecord } from './simulation.ts';
import { readFileSync } from 'node:fs';
import { starterResults } from './lab-data.ts';
import { wilson95 } from './statistics.ts';
import { summarizeBot } from './simulation.ts';
import * as labData from './lab-data.ts';

test('match outcomes include winnerless double defeats once and respect pair initiative', () => {
  const game = createGame('bot'); game.winner = 0; game.phase = 'finished';
  const stats = createMatchStats(game); stats.first = 0;
  const snapshot = matchSnapshot(game, stats);
  const reasons = ['health', 'sanity', 'both', 'double-defeat'] as const;
  const records: MatchRecord[] = Array.from({ length: 750 }, (_, index) => {
    const reason = reasons[index < 75 ? 0 : index < 225 ? 1 : index < 450 ? 2 : 3];
    return { index, seed: index, bots: ['easy', 'medium'], status: 'completed', snapshot: { ...snapshot, first: index % 2 as 0 | 1, winner: reason === 'double-defeat' ? undefined : 0, telemetry: { ...snapshot.telemetry!, winReason: reason } } };
  });
  const outcomeGames = (labData as unknown as { outcomeGames: (r: MatchRecord[], a?: BotDifficulty, b?: BotDifficulty, starts?: boolean) => MatchRecord[] }).outcomeGames;
  const count = (items: MatchRecord[]) => reasons.map(reason => items.filter(item => item.snapshot?.telemetry?.winReason === reason).length);
  assert.deepEqual(count(outcomeGames(records)), [75, 150, 225, 300]);
  assert.deepEqual(count(outcomeGames(records, 'easy', 'medium', true)), [38, 75, 112, 150]);
  assert.deepEqual(count(outcomeGames(records, 'medium', 'easy', false)), [38, 75, 112, 150]);
  const extra = [
    ...(['failed', 'limited', 'cancelled'] as const).map((status, index) => ({ ...records[0], index: 750 + index, status })),
    { ...records[0], index: 753, snapshot: { ...snapshot, telemetry: undefined } },
  ];
  assert.deepEqual(count(outcomeGames([...records, ...extra])), [75, 150, 225, 300]);
  assert.equal(outcomeGames([...records, ...extra]).length, 751);
  assert.equal(outcomeGames([extra[3]])[0].snapshot?.telemetry, undefined);
  assert.equal(observations(records, 'easy', 'medium', {}).length, 450);
  assert.equal(summarizeBot(records, 'easy', { opponent: 'medium' }).wins, 450);
  assert.equal(labData.pooledGames(labData.pooledObservations(records, {})).length, 450);
  const mirror = { ...records[0], bots: ['easy', 'easy'] as [BotDifficulty, BotDifficulty] };
  assert.equal(outcomeGames([mirror], 'easy', 'easy', true).length, 1);
  assert.equal(outcomeGames([mirror], 'easy', 'easy', false).length, 1);
});

test('progress percentage never displays completion before all records are processed', () => {
  assert.equal(labData.progressPercent(0, 0), '0 %');
  assert.equal(labData.progressPercent(0, 30), '0 %');
  assert.equal(labData.progressPercent(1, 30), '3,33 %');
  assert.equal(labData.progressPercent(240099, 240100), '99,99 %');
  assert.equal(labData.progressPercent(240100, 240100), '100 %');
});

test('general card usage aggregates both players and excludes incomplete matches', () => {
  const game = createGame('bot'); game.winner = 0; game.phase = 'finished';
  const stats = createMatchStats(game);
  stats.cardActions[0].plays = { C01: 2, C04: 1 };
  stats.cardActions[1].plays = { C01: 3, C04: 2 };
  const record: MatchRecord = { index: 0, seed: 1, bots: ['easy', 'medium'], status: 'completed', snapshot: matchSnapshot(game, stats) };
  const summary = summarizeBot([record, { ...record, index: 1, status: 'failed' }], undefined);
  assert.deepEqual(summary.cardActions.top.creature, [{ id: 'C01', count: 5 }]);
  assert.deepEqual(summary.cardActions.top.spell, [{ id: 'C04', count: 3 }]);
  assert.equal(summary.cardActions.observations, 2);
  assert.deepEqual(summarizeBot([record], 'easy').cardActions.top.creature, [{ id: 'C01', count: 2 }]);
  record.snapshot!.players[0].cardActions!.plays = { C01: 2, C02: 1, C03: 1, M01: 1, M02: 1, H01: 1 };
  assert.equal(summarizeBot([record], undefined).cardActions.top.creature.length, 6);
  assert.equal(summarizeBot([record], 'easy').cardActions.top.creature.length, 5);
  const renderedCount = (bot?: BotDifficulty) => labData.renderTopCards(summarizeBot([record], bot).cardActions.top)
    .split('<strong>Hechizos</strong>')[0].match(/class="top-card-bar"/g)?.length;
  assert.equal(renderedCount('easy'), 5);
  assert.equal(renderedCount(), 6);
});

test('pooled role filter selects the actual starter', () => {
  const game = createGame('bot'); game.winner = 0; game.phase = 'finished';
  const stats = createMatchStats(game); stats.first = 1;
  const record: MatchRecord = { index: 0, seed: 1, bots: ['easy', 'medium'], status: 'completed', snapshot: matchSnapshot(game, stats) };
  const pooled = (labData as unknown as { pooledObservations?: (r: MatchRecord[], f: object) => { owner: number }[] }).pooledObservations;
  assert.equal(typeof pooled, 'function');
  assert.deepEqual(pooled!([record], { starts: true }).map(row => row.owner), [1]);
  assert.deepEqual(pooled!([record], { starts: false }).map(row => row.owner), [0]);
});

test('general duration counts each completed game once', () => {
  const game = createGame('bot'); game.winner = 0; game.phase = 'finished';
  const stats = createMatchStats(game); stats.first = 1;
  const record: MatchRecord = { index: 0, seed: 1, bots: ['easy', 'medium'], status: 'completed', snapshot: matchSnapshot(game, stats) };
  const data = labData as unknown as { pooledObservations?: (r: MatchRecord[], f: object) => unknown[]; pooledGames?: (rows: unknown[]) => unknown[] };
  assert.equal(typeof data.pooledObservations, 'function');
  assert.equal(typeof data.pooledGames, 'function');
  const rows = data.pooledObservations!([record, { ...record, index: 1, status: 'failed' }], {});
  assert.equal(rows.length, 2);
  assert.equal(data.pooledGames!(rows).length, 1);
});

test('report consumes the accessible ECharts presentation', async () => {
  const { chartOption } = await import('./lab-charts.ts');
  const option = chartOption('box', [1, 3, 5], [2], ['A', 'B'], 'Turnos', { a: '#fff', b: '#aaa', text: '#fff', muted: '#ccc', grid: '#333', surface: '#111' });
  assert.match(JSON.stringify(option.aria), /mediana 3/);
  const source = readFileSync(new URL('../lab.ts', import.meta.url), 'utf8');
  assert.match(source, /createCharts\(results\)/);
  assert.match(source, /charts\.update\(/);
});

test('histogram uses shared integer intervals with exact boundary counts', async () => {
  const { chartOption } = await import('./lab-charts.ts');
  const palette = { a: '#fff', b: '#aaa', text: '#fff', muted: '#ccc', grid: '#333', surface: '#111' };
  const histogram = (a: number[], b: number[]) => chartOption('histogram', a, b, ['A', 'B'], 'Turnos', palette) as unknown as {
    xAxis: { data: string[] }; series: { data: number[] }[]; aria: { label: { description: string } };
  };
  const pair = histogram([1.2, 2, 3.9, 4], [1, 2.5, 4]);
  assert.deepEqual(pair.xAxis.data, ['[1, 2)', '[2, 3)', '[3, 4]']);
  assert.deepEqual(pair.series.map(series => series.data), [[1, 1, 2], [1, 1, 1]]);
  assert.deepEqual((pair.series as unknown as { label: { formatter: string } }[]).map(series => series.label.formatter), ['A', 'B']);
  assert.match(pair.aria.label.description, /\[1, 2\).*A 1, B 1/);
  assert.match(pair.aria.label.description, /\[3, 4\].*A 2, B 1/);
  for (const data of [[4], [4.5], []]) {
    const option = histogram(data, []);
    assert.equal(option.xAxis.data.length, 1);
    assert.equal(option.series[0].data[0], data.length);
    assert.match(option.xAxis.data[0], /^\[-?\d+, -?\d+\]$/);
  }
  const wide = histogram([-2.5, 40], [0, 39.5]);
  assert.ok(wide.xAxis.data.length <= 8);
  assert.equal(wide.series[0].data.reduce((a, b) => a + b, 0), 2);
  assert.equal(wide.series[1].data.reduce((a, b) => a + b, 0), 2);
});

test('starter reporting uses actual initiative and ignores incomplete games', () => {
  const game = createGame('bot'); game.winner = 0; game.phase = 'finished';
  const stats = createMatchStats(game); stats.first = 1;
  const record: MatchRecord = { index: 0, seed: 1, bots: ['easy', 'easy'], status: 'completed', snapshot: matchSnapshot(game, stats) };
  assert.deepEqual(starterResults([record, { ...record, index: 1, status: 'failed' }], 'easy', 'easy', {}), { wins: 0, count: 1 });
  assert.deepEqual(observations([record], 'easy', 'easy', { starts: true }).map(row => row.owner), [1]);
  const sample = Array.from({ length: 23 }, (_, index) => ({ ...record, index }));
  assert.deepEqual(starterResults(sample, 'easy', 'easy', {}), { wins: 0, count: 23 });
  assert.deepEqual(matrixCell(sample, 'easy', 'easy'), { wins: 23, count: 46 });
  assert.equal(wilson95(0, 0), null);
  assert.ok(wilson95(0, 23)![1] > 0);
});

test('pair selection preserves orientation without duplicating matchups', () => {
  const pairs = BOT_DIFFICULTIES.flatMap((a, i) => BOT_DIFFICULTIES.slice(i).map(b => [a.id, b.id] as [BotDifficulty, BotDifficulty]));
  const index = orientPair(pairs, 'easy', 'medium');
  assert.deepEqual(pairs[index], ['easy', 'medium']);
  assert.equal(orientPair(pairs, 'medium', 'easy'), index);
  assert.deepEqual(pairs[index], ['medium', 'easy']);
  const mirror = orientPair(pairs, 'easy', 'easy');
  assert.deepEqual(pairs[mirror], ['easy', 'easy']);
  assert.equal(pairs.length, 15);
  assert.equal(new Set(pairs.map(pair => [...pair].sort().join(':'))).size, 15);
});

test('matrix and filtered observations use both mirror owners and real denominators', () => {
  const game = createGame('bot'); game.winner = 0; game.phase = 'finished';
  const stats = createMatchStats(game); stats.first = 1;
  const record: MatchRecord = { index: 0, seed: 1, bots: ['easy', 'easy'], status: 'completed', snapshot: matchSnapshot(game, stats) };
  assert.deepEqual(matrixCell([record], 'easy', 'easy'), { wins: 1, count: 2 });
  assert.deepEqual(matrixCell([], 'easy', 'easy'), { wins: 0, count: 0 });
  assert.deepEqual(observations([record], 'easy', 'easy', { starts: true }).map(o => o.owner), [1]);
  assert.deepEqual(observations([record], 'easy', 'easy', { side: 0, starts: false }).map(o => o.owner), [0]);
  const failed = { ...record, status: 'failed' as const };
  assert.equal(observations([failed], 'easy', 'easy', {}).length, 0);
  const distinct: MatchRecord = { ...record, bots: ['easy', 'medium'] };
  assert.deepEqual(matrixCell([distinct], 'easy', 'medium'), { wins: 1, count: 1 });
  assert.deepEqual(matrixCell([distinct], 'medium', 'easy'), { wins: 0, count: 1 });
});

test('running updates target result containers instead of replacing filter controls or details', () => {
  const html = readFileSync(new URL('../../lab.html', import.meta.url), 'utf8');
  const source = readFileSync(new URL('../lab.ts', import.meta.url), 'utf8');
  for (const id of ['pair', 'starts']) assert.match(html, new RegExp(`id="${id}"`));
  assert.doesNotMatch(html, /id="(?:side|position-filter)"/);
  assert.match(html, /<details><summary>Tabla exacta[^]*id="exact"[^]*<\/details>/);
  assert.match(source, /results\.innerHTML/);
  assert.match(source, /exact\.innerHTML/);
  assert.doesNotMatch(source, /(?:document\.body|pairSelect|metricSelect|side|starts)\.innerHTML\s*=/);
});

test('charts stay finite and accessible for empty, single and constant samples', () => {
  for (const data of [[[], []], [[3], []], [[4, 4], [4]]] as number[][][]) {
    for (const type of ['box', 'histogram', 'line'] as const) {
      const svg = chartSVG(type, data[0], data[1], ['A', 'B'], 'Turnos');
      assert.match(svg, /<title>/); assert.match(svg, /<desc>/);
      assert.doesNotMatch(svg, /NaN|Infinity/);
      assert.match(svg, /n=/);
    }
  }
});
