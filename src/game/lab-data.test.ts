import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matrixCell, observations, chartSVG, orientPair } from './lab-data.ts';
import { BOT_DIFFICULTIES } from './bots.ts';
import type { BotDifficulty } from './bots.ts';
import { createGame } from './engine.ts';
import { createMatchStats, matchSnapshot } from './statistics.ts';
import type { MatchRecord } from './simulation.ts';
import { readFileSync } from 'node:fs';

test('pair selection preserves orientation without duplicating matchups', () => {
  const pairs = BOT_DIFFICULTIES.flatMap((a, i) => BOT_DIFFICULTIES.slice(i).map(b => [a.id, b.id] as [BotDifficulty, BotDifficulty]));
  const index = orientPair(pairs, 'easy', 'medium');
  assert.deepEqual(pairs[index], ['easy', 'medium']);
  assert.equal(orientPair(pairs, 'medium', 'easy'), index);
  assert.deepEqual(pairs[index], ['medium', 'easy']);
  const mirror = orientPair(pairs, 'easy', 'easy');
  assert.deepEqual(pairs[mirror], ['easy', 'easy']);
  assert.equal(pairs.length, 10);
  assert.equal(new Set(pairs.map(pair => [...pair].sort().join(':'))).size, 10);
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
  for (const id of ['pair', 'starts', 'metric', 'side']) assert.match(html, new RegExp(`id="${id}"`));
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
