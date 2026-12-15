import type { BotDifficulty } from './bots.ts';
import type { BotFilter, MatchRecord, summarizeBot } from './simulation.ts';
import { PLAYABLE_CARD_BY_ID as CARDS } from './cards.ts';
import { describe } from './statistics.ts';

export function progressPercent(processed: number, total: number): string {
  const value = total ? processed / total * 100 : 0;
  return `${(processed < total ? Math.min(value, 99.99) : value).toLocaleString('es', { maximumFractionDigits: 2 })} %`;
}

export function orientPair(pairs: [BotDifficulty, BotDifficulty][], a: BotDifficulty, b: BotDifficulty): number {
  const index = pairs.findIndex(pair => (pair[0] === a && pair[1] === b) || (pair[0] === b && pair[1] === a));
  if (index >= 0) pairs[index] = [a, b];
  return index;
}

export function observations(records: readonly MatchRecord[], bot: BotDifficulty | undefined, opponent: BotDifficulty | undefined, filter: BotFilter) {
  return [...records].sort((a, b) => a.index - b.index).flatMap(record => {
    if (record.status !== 'completed' || record.snapshot?.winner === undefined) return [];
    const snapshot = record.snapshot;
    return ([0, 1] as const).filter(owner => (bot === undefined || record.bots[owner] === bot) && (opponent === undefined || record.bots[1 - owner] === opponent)
      && (filter.side === undefined || filter.side === owner)
      && (filter.starts === undefined || (snapshot.first === owner) === filter.starts))
      .map(owner => ({ owner, record, snapshot, player: snapshot.players[owner], won: snapshot.winner === owner }));
  });
}

export function outcomeGames(records: readonly MatchRecord[], bot?: BotDifficulty, opponent?: BotDifficulty, starts?: boolean) {
  return records.filter(record => {
    if (record.status !== 'completed' || !record.snapshot) return false;
    if (bot === undefined || opponent === undefined) return true;
    return ([0, 1] as const).some(owner => record.bots[owner] === bot && record.bots[1 - owner] === opponent
      && (starts === undefined || (record.snapshot!.first === owner) === starts));
  });
}

export function matrixCell(records: readonly MatchRecord[], bot: BotDifficulty, opponent: BotDifficulty) {
  const items = observations(records, bot, opponent, {});
  return { wins: items.filter(item => item.won).length, count: items.length };
}

export function pooledObservations(records: readonly MatchRecord[], filter: BotFilter) {
  return observations(records, undefined, undefined, filter);
}

export function pooledGames(items: ReturnType<typeof pooledObservations>) {
  return [...new Map(items.map(item => [item.record.index, item])).values()];
}

export function starterResults(records: readonly MatchRecord[], bot: BotDifficulty, opponent: BotDifficulty, filter: BotFilter) {
  const items = observations(records, bot, opponent, { ...filter, starts: true });
  return { wins: items.filter(item => item.won).length, count: items.length };
}

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
export function renderTopCards(top: ReturnType<typeof summarizeBot>['cardActions']['top']): string {
  return (['creature', 'spell', 'equipment'] as const).map(kind => {
    const title = { creature: 'Criaturas', spell: 'Hechizos', equipment: 'Armamento' }[kind];
    const items = top[kind], max = items[0]?.count ?? 1;
    return `<li><strong>${title}</strong><ul>${items.map(item => `<li><span class="top-card-name">${esc(CARDS[item.id].name)}</span><span class="top-card-measure"><span class="top-card-track" aria-hidden="true"><span class="top-card-bar" style="width:${item.count / max * 100}%"></span></span> <span class="top-card-count">${item.count}</span></span></li>`).join('') || '<li>Sin cartas jugadas</li>'}</ul></li>`;
  }).join('');
}

const fmt = (n: number) => Number(n.toFixed(2));

/** Compact accessible SVGs. Histogram bins and boxplot axes are shared by both samples. */
export function chartSVG(type: 'box' | 'histogram' | 'line', a: readonly number[], b: readonly number[], names: readonly string[], metric: string): string {
  let min = Infinity, max = -Infinity;
  for (const values of [a, b]) for (const value of values) if (Number.isFinite(value)) {
    min = Math.min(min, value); max = Math.max(max, value);
  }
  if (min === Infinity) { min = 0; max = 1; }
  if (min === max) { min -= 0.5; max += 0.5; }
  const x = (v: number) => fmt(55 + (v - min) / (max - min) * 500);
  let content = '';
  let detail = '';
  if (type === 'box') {
    [a, b].forEach((values, i) => {
      const d = describe(values), y = 55 + i * 55;
      detail += ` ${names[i]}: ${d.count ? `mínimo ${fmt(d.min!)}, Q1 ${fmt(d.q1!)}, mediana ${fmt(d.median!)}, Q3 ${fmt(d.q3!)}, máximo ${fmt(d.max!)}` : 'sin observaciones'}.`;
      if (d.count) content += `<line x1="${x(d.min!)}" y1="${y}" x2="${x(d.max!)}" y2="${y}" stroke="currentColor"/><rect x="${x(d.q1!)}" y="${y - 12}" width="${fmt(x(d.q3!) - x(d.q1!))}" height="24" class="series${i}"/><line x1="${x(d.median!)}" x2="${x(d.median!)}" y1="${y - 12}" y2="${y + 12}" stroke="currentColor"/>`;
    });
  } else if (type === 'histogram') {
    const bins = 8, counts = [a, b].map(values => {
      const result = Array<number>(bins).fill(0);
      values.forEach(value => result[Math.min(bins - 1, Math.max(0, Math.floor((value - min) / (max - min) * bins)))]++);
      return result;
    });
    const peak = Math.max(1, ...counts.flat());
    detail = ` Frecuencias por intervalo de menor a mayor: ${names[0]} ${counts[0].join(', ')}; ${names[1]} ${counts[1].join(', ')}.`;
    counts.forEach((row, series) => row.forEach((count, i) => {
      const height = count / peak * 95;
      content += `<rect class="series${series}" x="${fmt(55 + i * 62.5 + series * 27)}" y="${fmt(125 - height)}" width="25" height="${fmt(height)}"/>`;
    }));
    content += `<text x="5" y="32">${peak}</text><text x="5" y="125">0</text>`;
  } else {
    [a, b].forEach((values, series) => {
      const stride = Math.max(1, Math.ceil(values.length / 240));
      const points = values.flatMap((v, i) => (i % stride === 0 || i === values.length - 1) ? [`${fmt(55 + i / Math.max(1, Math.max(a.length, b.length) - 1) * 500)},${fmt(125 - v * 95)}`] : []);
      if (points.length) content += `<polyline points="${points.join(' ')}" class="line${series}"/><circle cx="${points.at(-1)!.split(',')[0]}" cy="${points.at(-1)!.split(',')[1]}" r="3" class="series${series}"/>`;
    });
    min = 0; max = 1;
    detail = ` Tasas finales: ${names[0]} ${a.length ? `${fmt(a[a.length - 1] * 100)} %` : 'sin observaciones'}; ${names[1]} ${b.length ? `${fmt(b[b.length - 1] * 100)} %` : 'sin observaciones'}.`;
    content += '<text x="5" y="30">100 %</text><text x="5" y="125">0 %</text>';
  }
  const axis = type === 'line' ? `Observaciones completadas: 1 a ${Math.max(a.length, b.length)}` : `${esc(metric)}: ${fmt(min)} a ${fmt(max)}`;
  return `<svg viewBox="0 0 580 190" role="img" aria-label="${esc(metric)}"><title>${esc(metric)}</title><desc>${esc(names[0])} n=${a.length}; ${esc(names[1])} n=${b.length}. ${axis}${esc(detail)}</desc><line x1="55" y1="125" x2="555" y2="125" stroke="currentColor"/>${content}<text x="55" y="151">${axis}</text><text x="55" y="174">${esc(names[0])} n=${a.length} (continuo)</text><text x="310" y="174">${esc(names[1])} n=${b.length} (discontinuo)</text></svg>`;
}
