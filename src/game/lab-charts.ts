import { init, use } from 'echarts/core.js';
import type { EChartsCoreOption, EChartsType } from 'echarts/core.js';
import { BarChart, BoxplotChart, LineChart, ScatterChart } from 'echarts/charts.js';
import { AriaComponent, GridComponent, TooltipComponent } from 'echarts/components.js';
import { SVGRenderer } from 'echarts/renderers.js';
import { describe } from './statistics.ts';

use([BarChart, BoxplotChart, LineChart, ScatterChart, AriaComponent, GridComponent, TooltipComponent, SVGRenderer]);

type Kind = 'mean' | 'box' | 'histogram' | 'line';
type Palette = { a: string; b: string; text: string; muted: string; grid: string; surface: string };
const format = (value: number) => value.toLocaleString('es', { maximumFractionDigits: 2 });

export function chartOption(kind: Kind, a: readonly number[], b: readonly number[], names: readonly string[], caption: string, palette: Palette): EChartsCoreOption {
  const samples = (names.length === 1 ? [a] : [a, b]).map(values => values.filter(Number.isFinite));
  const categories = names.length === 1 ? names : ['A', 'B'];
  const colors = [palette.a, palette.b];
  const descriptions = samples.map((values, i) => {
    if (!values.length) return `${names[i]}: sin observaciones`;
    const prefix = `${names[i]}: n=${values.length}`;
    if (kind === 'line') return `${prefix}, tasa final ${values[values.length - 1] * 100} %`;
    if (kind === 'histogram') return prefix;
    const d = describe(values);
    if (kind === 'mean') return `${prefix}, media ${d.mean}`;
    return `${prefix}, mínimo ${d.min}, Q1 ${d.q1}, mediana ${d.median}, Q3 ${d.q3}, máximo ${d.max}, media ${d.mean}`;
  });
  const category = { type: 'category', axisTick: { show: false }, axisLine: { show: false }, axisLabel: { color: palette.muted, fontSize: 12 } };
  const value = { type: 'value', axisLabel: { color: palette.muted, fontSize: 11, formatter: format }, splitLine: { lineStyle: { color: palette.grid, type: 'dashed' } } };
  const option = {
    animation: false,
    textStyle: { fontFamily: 'Segoe UI, system-ui, sans-serif', color: palette.text },
    color: colors,
    aria: { enabled: true, label: { description: `${caption}. ${descriptions.join('; ')}.` } },
    grid: { left: 12, right: 22, top: 12, bottom: 8, outerBoundsMode: 'same' },
    tooltip: { trigger: 'item', confine: true, backgroundColor: palette.surface, borderColor: palette.grid, textStyle: { color: palette.text }, renderMode: 'richText',
      valueFormatter: (v: unknown) => typeof v === 'number' ? format(v) : String(v),
    },
  };
  if (kind === 'mean') {
    return { ...option, xAxis: value, yAxis: { ...category, inverse: true, data: categories }, series: [{
      type: 'bar', name: 'Media', barWidth: 19,
      data: samples.map((values, i) => ({ name: names[i], value: describe(values).mean, itemStyle: { color: colors[i], borderRadius: [0, 3, 3, 0] } })),
    }] };
  }
  if (kind === 'box') {
    return { ...option, xAxis: value, yAxis: { ...category, inverse: true, data: categories }, series: [{
      type: 'boxplot', name: caption, boxWidth: [14, 28],
      data: samples.map((values, i) => {
        const d = describe(values);
        return { name: names[i], value: d.count ? [d.min, d.q1, d.median, d.q3, d.max] : ['-', '-', '-', '-', '-'], itemStyle: { color: palette.surface, borderColor: colors[i], borderWidth: 2 } };
      }),
    }, { type: 'scatter', name: 'Media', symbol: 'diamond', symbolSize: 11,
      data: samples.flatMap((values, i) => { const d = describe(values); return d.mean === null ? [] : [{ value: [d.mean, i], itemStyle: { color: colors[i], borderColor: palette.surface, borderWidth: 1 } }]; }),
    }] };
  }
  if (kind === 'line') {
    return { ...option, tooltip: { ...option.tooltip, trigger: 'axis' },
      xAxis: { ...value, min: 1, minInterval: 1, name: 'Partidas observadas', nameLocation: 'middle', nameGap: 28, splitLine: { show: false } },
      yAxis: { ...value, min: 0, max: 100, axisLabel: { color: palette.muted, formatter: '{value} %' } },
      grid: { left: 12, right: 20, top: 16, bottom: 40, outerBoundsMode: 'same' },
      series: samples.map((values, i) => ({ name: names[i], type: 'line', showSymbol: values.length === 1, symbolSize: 7, smooth: false,
        data: values.map((v, index) => [index + 1, v * 100]), lineStyle: { width: 2.5, type: i ? 'dashed' : 'solid' }, itemStyle: { color: colors[i] },
      })),
    };
  }
  const hasSamples = samples.some(values => values.length);
  let min = hasSamples ? Infinity : 0, max = hasSamples ? -Infinity : 1;
  for (const values of samples) for (const value of values) {
    min = Math.min(min, value);
    max = Math.max(max, value);
  }
  if (min === max) { min -= 0.5; max += 0.5; }
  const bins = 8, step = (max - min) / bins;
  const labels = Array.from({ length: bins }, (_, i) => `${format(min + step * i)}–${format(min + step * (i + 1))}`);
  const counts = samples.map(values => {
    const result = Array<number>(bins).fill(0);
    values.forEach(v => result[Math.min(bins - 1, Math.max(0, Math.floor((v - min) / step)))]++);
    return result;
  });
  const intervals = hasSamples ? ` Intervalos compartidos (incluyen el extremo inferior; solo el último incluye el superior): ${labels.map((_, i) => `${min + step * i} a ${min + step * (i + 1)}: ${categories.map((name, j) => `${name} ${counts[j][i]}`).join(', ')}`).join('; ')}.` : '';
  return { ...option, aria: { enabled: true, label: { description: `${option.aria.label.description}${intervals}` } }, tooltip: { ...option.tooltip, trigger: 'axis' },
    xAxis: { ...category, data: labels, axisLabel: { color: palette.muted, fontSize: 10, rotate: 30 } }, yAxis: { ...value, minInterval: 1 },
    series: samples.map((_, i) => ({ name: names[i], type: 'bar', data: counts[i], itemStyle: { color: colors[i], borderRadius: [2, 2, 0, 0] }, barMaxWidth: 22 })),
  };
}

/** Keep chart instances attached across live updates; hidden distributions initialize on expansion. */
export function createCharts(root: HTMLElement) {
  const instances = new Map<HTMLElement, EChartsType>();
  const observer = new ResizeObserver(entries => entries.forEach(({ target }) => {
    if ((target as HTMLElement).clientWidth) instances.get(target as HTMLElement)?.resize();
  }));
  const style = getComputedStyle(root);
  const color = (name: string) => style.getPropertyValue(`--color-${name}`).trim();
  const palette = { a: color('primary'), b: color('secondary'), text: color('base-content'), muted: color('base-content'), grid: color('base-300'), surface: color('base-200') };
  return {
    update(id: string, kind: Kind, a: readonly number[], b: readonly number[], names: readonly string[], caption: string) {
      const host = root.querySelector<HTMLElement>(`[data-chart="${id}"]`);
      if (!host || !host.clientWidth || host.closest('details:not([open])')) return;
      // An empty sample has no estimate: retain a readable empty state instead of a zero-height bar.
      if (!a.length && !b.length) {
        instances.get(host)?.dispose(); instances.delete(host); observer.unobserve(host);
        host.removeAttribute('aria-label'); host.removeAttribute('role');
        host.innerHTML = '<p class="chart-empty">Sin observaciones completadas para esta vista.</p>';
        return;
      }
      let chart = instances.get(host);
      if (!chart) {
        host.replaceChildren(); chart = init(host, undefined, { renderer: 'svg' });
        instances.set(host, chart); observer.observe(host);
      }
      chart.setOption(chartOption(kind, a, b, names, caption, palette), { notMerge: true });
    },
    clear() { observer.disconnect(); instances.forEach(chart => chart.dispose()); instances.clear(); },
  };
}
