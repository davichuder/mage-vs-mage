import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chartOption } from './lab-charts.ts';

const palette = { a: '#fff', b: '#aaa', text: '#fff', muted: '#ccc', grid: '#333', surface: '#111' };
const option = (kind: 'mean' | 'box', a: number[], b: number[] = []) => chartOption(kind, a, b, ['A', 'B'], 'Turnos', palette) as any;

test('violin uses density only for varied samples and marks measured means', () => {
  const dense = option('mean', [0, 1, 2, 3, 10, 10, 10, 10], [0]);
  const density = dense.series.find((s: any) => s.type === 'custom' && s.name === 'Densidad');
  assert.ok(density);
  assert.deepEqual(density.encode, { x: [0, 2], y: 1 });
  const mean = dense.series.find((s: any) => s.name === 'Media');
  assert.deepEqual(mean.data.map((d: any) => d.value), [[5.75, 0], [0, 1]]);
  const line = mean.renderItem({}, { value: (i: number) => [5.75, 0][i], coord: ([x, y]: number[]) => [x * 10, y * 100] });
  assert.equal(line.type, 'line');
  assert.deepEqual(line.shape, { x1: 57.5, y1: -18, x2: 57.5, y2: 18 });
  const sparse = option('mean', [0, 2], [4, 4, 4, 4, 4, 4, 4, 4]);
  assert.ok(!sparse.series.some((s: any) => s.name === 'Densidad'));
  assert.match(sparse.aria.label.description, /observaciones/);
  assert.deepEqual(option('mean', [], []).series.find((s: any) => s.name === 'Media').data, []);
});

test('sparse A and dense B retain their own lanes and geometry', () => {
  const chart = option('mean', [1, 3], [0, 1, 2, 3, 10, 10, 10, 10]);
  const density = chart.series.find((s: any) => s.name === 'Densidad');
  assert.deepEqual(density.data.map((d: any) => d.value), [[0, 1, 10]]);
  assert.deepEqual(chart.series.find((s: any) => s.name === 'Observaciones').data.map((d: any) => d.value), [[1, 0], [3, 0]]);
  assert.deepEqual(chart.series.find((s: any) => s.name === 'Media').data.map((d: any) => d.value), [[2, 0], [5.75, 1]]);
  const polygon = density.renderItem({ dataIndex: 0 }, { coord: ([x, y]: number[]) => [x * 10, y * 100] });
  assert.equal(polygon.style.fill, palette.b);
  assert.equal(polygon.shape.points.length, 66);
  assert.equal(Math.min(...polygon.shape.points.map((p: number[]) => p[0])), 0);
  assert.equal(Math.max(...polygon.shape.points.map((p: number[]) => p[0])), 100);
  assert.ok(polygon.shape.points.every((p: number[]) => p[1] >= 82 && p[1] <= 118));
});

test('box marks only the median using five-number geometry', () => {
  const box = option('box', [0, 1, 2, 3, 10]);
  assert.deepEqual(box.series[0].data[0].value, [0, 1, 2, 3, 10]);
  assert.equal(box.series.length, 1);
  assert.doesNotMatch(box.aria.label.description, /\bmedia\b/);
});
