import { BOT_DIFFICULTIES } from './game/bots.ts';
import type { BotDifficulty } from './game/bots.ts';
import { batchAttempts, LAB_PRESETS, planBatch, summarizeBot } from './game/simulation.ts';
import type { BatchConfig, MatchRecord } from './game/simulation.ts';
import type { Distribution } from './game/statistics.ts';
import { starterResults, observations, orientPair, outcomeGames, pooledObservations, pooledGames, progressPercent, renderTopCards } from './game/lab-data.ts';
import { createCharts, hasDensity } from './game/lab-charts.ts';
import { describe, wilson95 } from './game/statistics.ts';
import { beginSession, receive, requestCancel } from './game/batch-session.ts';
import type { Session } from './game/batch-session.ts';
import { canResumeLab, exclusiveLab, readLab, supportsLabRevision, withLabDatabase, writeLab } from './game/lab-storage.ts';
import type { LabBatch, LabCommand, LabMessage, SavedLab } from './game/lab-storage.ts';

const el = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const form = el<HTMLFormElement>('#setup');
const cancel = el<HTMLButtonElement>('#cancel'), pause = el<HTMLButtonElement>('#pause');
const start = el<HTMLButtonElement>('#setup button[type="submit"]'), resume = el<HTMLButtonElement>('#resume'), clear = el<HTMLButtonElement>('#clear-results');
const workers = form.elements.namedItem('workers') as HTMLSelectElement;
const availableThreads = Math.max(1, navigator.hardwareConcurrency || 1);
const automaticWorkers = Math.max(1, Math.floor(availableThreads / 2));
workers.options[0].text = `Automático (${automaticWorkers})`;
for (let count = 1; count <= availableThreads; count++) workers.add(new Option(String(count), String(count)));
const starts = el<HTMLSelectElement>('#starts');
const viewFilter = el<HTMLElement>('#view-filter');
const status = el<HTMLElement>('#status'), current = el<HTMLElement>('#current');
const results = el<HTMLElement>('#results'), failures = el<HTMLElement>('#failures'), progress = el<HTMLProgressElement>('#progress');
const charts = createCharts(results);
let comparisonKey = '';
const matrix = el<HTMLElement>('#matrix'), exact = el<HTMLElement>('#exact');
const pairSelect = el<HTMLSelectElement>('#pair');
const botA = form.elements.namedItem('botA') as HTMLSelectElement, botB = form.elements.namedItem('botB') as HTMLSelectElement;
const size = form.elements.namedItem('size') as HTMLSelectElement;
for (const preset of LAB_PRESETS) size.add(new Option('', String(preset.gamesPerPair)));
const mode = form.elements.namedItem('mode') as HTMLSelectElement;
const seedInput = form.elements.namedItem('seed') as HTMLInputElement;
mode.addEventListener('change', syncBotSelectors);
for (const bot of BOT_DIFFICULTIES) for (const select of [botA, botB]) select.add(new Option(bot.label, bot.id));
botB.value = 'medium';
function updateSizeOptions() {
  for (const [index, preset] of LAB_PRESETS.entries()) {
    const config: BatchConfig = { gamesPerPair: preset.gamesPerPair, seed: 0, ...(mode.value === 'pair' ? { bots: [botA.value as BotDifficulty, botB.value as BotDifficulty] } : {}) };
    const format = (value: number) => value.toLocaleString('es-ES', { useGrouping: 'always' });
    size.options[index].text = `±${format(preset.margin)} % de error · ${format(preset.gamesPerPair)}/config. · ${format(batchAttempts(config))} total`;
  }
}
for (const select of [mode, botA, botB]) select.addEventListener('change', updateSizeOptions);
updateSizeOptions();
let session: Session = { generation: 0, total: 0, running: false, records: [] };
let batch: LabBatch | undefined, loading = true, memoryOnly = false, pausing = false, paused = false;
let batchWorkers: number | undefined;
let storedBatchId: string | undefined, resumable = false;
const pairs = BOT_DIFFICULTIES.flatMap((a, i) => BOT_DIFFICULTIES.slice(i).map(b => [a.id, b.id] as [BotDifficulty, BotDifficulty]));
const pairIndex = (a: BotDifficulty, b: BotDifficulty) => pairs.findIndex(pair => (pair[0] === a && pair[1] === b) || (pair[0] === b && pair[1] === a));
let worker: Worker | undefined, timer: ReturnType<typeof setTimeout> | undefined;
const setupEditable = () => !loading && !worker && !session.running && !storedBatchId && !batch;
function syncBotSelectors() { botA.disabled = botB.disabled = !setupEditable() || mode.value !== 'pair'; }
let timingTimer: ReturnType<typeof setInterval> | undefined, segmentStarted: number | undefined;
let segmentFirstIndex = 0, timedGames = 0, timedTurns = 0;
const elapsedLabel = el('#elapsed-label'), elapsedValue = el('#elapsed'), etaValue = el('#eta');
const gamesRate = el('#games-rate'), turnsRate = el('#turns-rate'), timingNote = el('#timing-note');
const label = (id: BotDifficulty) => BOT_DIFFICULTIES.find(bot => bot.id === id)?.label ?? id;
const escape = (value: string) => value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
const number = (value: number | null) => value === null ? '—' : value.toLocaleString('es', { maximumFractionDigits: 2 });
const percent = (value: number | null) => value === null ? '—' : `${number(value * 100)} %`;
const values = (d: Distribution) => [d.count, d.min, d.max, d.mean, d.median, d.std, d.iqr].map(number).map(n => `<td>${n}</td>`).join('');
let scopeKey = '';
function syncScope() {
  const configured = batch?.config.bots;
  const fixed = configured?.length === 2 && configured.every(bot => BOT_DIFFICULTIES.some(item => item.id === bot)) ? configured : undefined;
  const ids = fixed ? BOT_DIFFICULTIES.filter(bot => fixed.includes(bot.id)) : BOT_DIFFICULTIES;
  const key = fixed ? [...fixed].sort().join(':') : 'all';
  if (scopeKey !== key) {
    scopeKey = key;
    pairSelect.replaceChildren();
    for (const [i, [a, b]] of pairs.entries()) {
      if (!fixed || pairIndex(...fixed) === i) pairSelect.add(new Option(`A: ${label(a)} vs B: ${label(b)}`, String(i)));
    }
    pairSelect.add(new Option('General · todos los enfrentamientos', 'general'));
    pairSelect.value = 'general';
    matrix.innerHTML = `<table class="table table-sm matrix"><thead><tr><th>Inicia / responde</th>${ids.map(bot => `<th>${escape(bot.label)}</th>`).join('')}</tr></thead><tbody>${ids.map(a => `<tr><th>${escape(a.label)}</th>${ids.map(b => {
      const legal = !fixed || (fixed[0] === fixed[1] ? a.id === b.id : a.id !== b.id);
      return `<td>${legal ? `<button type="button" data-pair="${pairIndex(a.id, b.id)}" data-a="${a.id}" data-b="${b.id}"></button>` : '—'}</td>`;
    }).join('')}</tr>`).join('')}</tbody></table>`;
  }
}
function selectPair(a: BotDifficulty, b: BotDifficulty) {
  const index = orientPair(pairs, a, b);
  const option = [...pairSelect.options].find(item => item.value === String(index));
  if (option) { option.text = `A: ${label(a)} vs B: ${label(b)}`; pairSelect.value = option.value; }
}
const metricLabels = {
  turns: 'Turnos de partida', summoned: 'Criaturas invocadas', destroyed: 'Criaturas propias destruidas', health: 'Vida final', sanity: 'Cordura final',
  spells: 'Hechizos lanzados', equipment: 'Armamentos jugados', scraps: 'Desguaces', discards: 'Descartes de limpieza',
} as const;
type Metric = keyof typeof metricLabels;

const distributionCharts = (metric: string) => `<p>Distribución</p><div class="metric-chart" data-chart="${metric}"></div><div class="distribution-stat" data-stat="${metric}-std"></div><p>Diagrama de caja</p><div class="distribution-chart" data-chart="${metric}-box"></div><div class="distribution-stat" data-stat="${metric}-iqr"></div><p data-histogram-caption>Histograma</p><div class="distribution-chart" data-chart="${metric}-histogram"></div><div class="distribution-stat" data-stat="${metric}-count"></div><p class="density-note" data-density="${metric}"></p>`;

function dashboard() {
  const records = session.records;
  syncScope();
  for (const button of matrix.querySelectorAll<HTMLButtonElement>('button[data-pair]')) {
    const cell = starterResults(records, button.dataset.a as BotDifficulty, button.dataset.b as BotDifficulty, {});
    const interval = wilson95(cell.wins, cell.count);
    button.innerHTML = `${cell.count ? percent(cell.wins / cell.count) : '—'} <small>(${cell.wins}/${cell.count})</small>${interval ? `<small>IC: ${interval.map(percent).join('–')}</small>` : ''}`;
  }
  const [a, b] = pairs[Number(pairSelect.value)] ?? pairs[0];
  const general = pairSelect.value === 'general';
  viewFilter.hidden = general;
  if (general) starts.value = '';
  const beginning = starts.value ? starts.value === 'yes' : undefined;
  const mirror = a === b;
  const filterA = { opponent: b, ...(beginning !== undefined ? { starts: beginning } : {}) };
  const filterB = { opponent: a, ...(beginning !== undefined ? { starts: !beginning } : {}) };
  const summaryA = summarizeBot(records, a, filterA), summaryB = summarizeBot(records, b, filterB);
  const first = summarizeBot(records, a, { opponent: b, starts: true });
  const second = summarizeBot(records, a, { opponent: b, starts: false });
  const splitMirrorStarts = mirror && beginning === undefined;
  const chartA = splitMirrorStarts ? { ...filterA, starts: true } : filterA;
  const chartB = splitMirrorStarts ? { ...filterB, starts: false } : filterB;
  const obsA = general ? pooledObservations(records, {}) : observations(records, a, b, chartA), obsB = general ? [] : observations(records, b, a, chartB);
  const games = general ? pooledGames(obsA) : [];
  const nameA = mirror ? `${label(a)} (comienza)` : label(a), nameB = mirror ? `${label(b)} (responde)` : label(b);
  const names = general ? ['General'] : mirror && beginning !== undefined ? [`${label(a)} (${beginning ? 'comienza' : 'responde'})`, `${label(b)} (${beginning ? 'responde' : 'comienza'})`]
    : [nameA, nameB];
  const sample = (items: typeof obsA, metric: Metric) => items.flatMap(({ snapshot, player }) => {
    if (metric === 'turns') return [snapshot.turns];
    if (metric === 'summoned' || metric === 'destroyed' || metric === 'health' || metric === 'sanity') return [player[metric]];
    return player.cardActions ? [player.cardActions[metric]] : [];
  });
  const cumulative = (items: typeof obsA) => { let wins = 0; return items.map((item, i) => (wins += Number(item.won)) / (i + 1)); };
  const metrics = Object.keys(metricLabels) as Metric[];
  const initiative = games.map(item => ({ ...item, won: item.snapshot.winner === item.snapshot.first }));
  const scoreText = general ? `${records.filter(record => record.status === 'completed').length} partidas completadas · ${obsA.length} observaciones de jugador. La duración cuenta una vez por partida con ganador.`
    : `Vista filtrada: ${label(a)} ${summaryA.wins}/${summaryA.completed} (${percent(summaryA.winRate)}) · ${label(b)} ${summaryB.wins}/${summaryB.completed} (${percent(summaryB.winRate)}).`;
  const nextKey = JSON.stringify([general ? 'general' : [a, b], beginning]);
  if (comparisonKey !== nextKey) {
    charts.clear();
    results.innerHTML = `<article class="comparison"><h3>${general ? 'General' : `${escape(label(a))} contra ${escape(label(b))}`}</h3><p data-score></p>${general ? '' : '<p>Victorias / partidas completadas.</p><div class="role-scores"><div data-role-score="starter" role="region" aria-label="Al comenzar"></div><div data-role-score="responder" role="region" aria-label="Al responder"></div></div>'}<h4>Evolución acumulada de victorias${general ? ' de quien comienza' : ''}</h4><div class="trend-chart" data-chart="trend"></div><div class="metric-grid">${metrics.map(metric => `<article class="metric-card"><h4>${escape(metricLabels[metric])}</h4><p data-summary="${metric}" hidden></p>${distributionCharts(metric)}</article>`).join('')}<article class="metric-card reason-card"><h4>Resultados por motivo</h4><p>Partidas: porcentaje sobre motivos conocidos; victorias por bot: porcentaje sobre motivos conocidos de sus victorias.</p><div data-reasons></div></article>${(['firstDamage', 'presence'] as const).map(metric => `<article class="metric-card"><h4>${metric === 'firstDamage' ? 'Turno del primer daño al mago rival' : 'Presencia en el tablero'}</h4>${distributionCharts(metric)}<p data-telemetry="${metric}"></p></article>`).join('')}</div><h4>Cartas más jugadas</h4><div class="top-cards">${names.map((name, i) => `<div>${general ? '' : `<strong>${escape(name)}</strong>`}<ul data-top="${i}"></ul></div>`).join('')}</div></article>`;
    comparisonKey = nextKey;
  }
  results.querySelector('[data-score]')!.textContent = `${scoreText} Una muestra pequeña no basta para concluir que hay una diferencia de habilidad. Los resultados con semillas emparejadas están correlacionados y no prueban diferencias pequeñas.`;
  if (!general) {
    for (const [role, starting] of [['starter', true], ['responder', false]] as const) {
      const bots = mirror ? [a] : [a, b];
      const section = results.querySelector(`[data-role-score="${role}"]`)!;
      section.innerHTML = `<h4>Al ${starting ? 'comenzar' : 'responder'}</h4><ul>${bots.map(bot => {
        const summary = summarizeBot(records, bot, { opponent: bot === a ? b : a, starts: starting });
        return `<li data-bot="${escape(bot)}">${escape(label(bot))}: ${summary.completed ? `${summary.wins}/${summary.completed} (${percent(summary.winRate)})` : '— (0/0)'}</li>`;
      }).join('')}</ul>`;
    }
  }
  const updateDistributionStats = (metric: string, samples: number[][]) => {
    const descriptions = samples.map(describe);
    for (const [key, label, get] of [
      ['std', 'Desvío estándar (DE)', (d: Distribution) => d.std],
      ['iqr', 'Rango intercuartílico (IQR)', (d: Distribution) => d.iqr],
      ['count', 'Muestras (n)', (d: Distribution) => d.count],
    ] as const) {
      results.querySelector(`[data-stat="${metric}-${key}"]`)!.textContent = `${label}: ${descriptions.map((d, i) => `${general ? '' : `${i ? 'B' : 'A'}: `}${d.count ? number(get(d)) : key === 'count' ? '0' : 'Sin datos'}`).join(' · ')}`;
    }
    const note = results.querySelector<HTMLElement>(`[data-density="${metric}"]`)!;
    note.textContent = samples.flatMap((values, i) => values.length && !hasDensity(values) ? [`${general ? '' : `${i ? 'B' : 'A'}: `}Observaciones; muestra insuficiente o constante para densidad`] : []).join(' · ');
    note.hidden = !note.textContent;
  };
  const summaries = general ? [summarizeBot(records, undefined)] : [summaryA, summaryB];
  summaries.forEach((summary, i) => { results.querySelector(`[data-top="${i}"]`)!.innerHTML = renderTopCards(summary.cardActions.top); });
  charts.update('trend', 'line', cumulative(general ? initiative : obsA), cumulative(obsB), names, 'Victorias acumuladas');
  for (const metric of metrics) {
    const aValues = sample(general && metric === 'turns' ? games : obsA, metric), bValues = sample(obsB, metric);
    const distributions = (general ? [aValues] : [aValues, bValues]).map(describe);
    results.querySelector(`[data-summary="${metric}"]`)!.textContent = distributions.map((d, i) => `${general ? '' : i ? 'B: ' : 'A: '}n=${d.count}, media ${number(d.mean)}, mediana ${number(d.median)}, IQR ${number(d.iqr)}, desv. est. ${number(d.std)}`).join(' · ');
    updateDistributionStats(metric, general ? [aValues] : [aValues, bValues]);
    charts.update(metric, 'mean', aValues, bValues, names, metricLabels[metric]);
    charts.update(`${metric}-box`, 'box', aValues, bValues, names, metricLabels[metric]);
    charts.update(`${metric}-histogram`, 'histogram', aValues, bValues, names, metricLabels[metric]);
  }
  const sides = general ? [obsA] : [obsA, obsB];
  const reasons = ['health', 'sanity', 'both', 'double-defeat'] as const;
  const reasonLabels = ['Vida', 'Cordura', 'Vida y cordura', 'Doble derrota'];
  const outcomeRecords = general ? outcomeGames(records) : outcomeGames(records, a, b, beginning);
  const lanes = [{ label: general ? 'General' : 'Partidas', snapshots: outcomeRecords.map(record => record.snapshot!) },
    ...(general ? [] : sides.map((items, i) => ({ label: `${i ? 'B' : 'A'}: ${names[i]}`, snapshots: items.filter(item => item.won).map(item => item.snapshot) })))];
  results.querySelector('[data-reasons]')!.innerHTML = lanes.map(({ label: lane, snapshots }) => {
    const measured = snapshots.filter(snapshot => reasons.some(reason => snapshot.telemetry?.winReason === reason));
    const rows = reasons.map((reason, j) => {
      const count = measured.filter(snapshot => snapshot.telemetry?.winReason === reason).length;
      return `<div class="reason-row" data-reason-row="${reasonLabels[j]}"><div class="reason-value"><span>${reasonLabels[j]}: ${count}/${measured.length}</span><strong>${percent(count / measured.length)}</strong></div><div class="reason-track" aria-hidden="true"><span class="reason-bar" data-reason-bar style="width:${count / measured.length * 100}%"></span></div></div>`;
    }).join('');
    return `<div class="reason-lane" data-reason-lane="${escape(lane)}"><strong>${escape(lane)}</strong><p>Motivos conocidos: ${measured.length}/${snapshots.length}</p>${measured.length ? `<div class="reason-rows">${rows}</div>` : '<p>Sin datos</p>'}</div>`;
  }).join('');
  for (const metric of ['firstDamage', 'presence'] as const) {
    const samples = sides.map(items => items.flatMap(({ snapshot, owner }) => {
      const telemetry = snapshot.telemetry;
      if (!telemetry) return [];
      if (metric === 'firstDamage') { const turn = telemetry.firstDamageTurn[owner]; return turn === null ? [] : [turn]; }
      const presence = telemetry.presence[owner];
      return presence.samples ? [presence.sum / presence.samples] : [];
    }));
    results.querySelector(`[data-telemetry="${metric}"]`)!.textContent = sides.map((items, i) => {
      const d = describe(samples[i]);
      const measured = items.filter(item => item.snapshot.telemetry);
      const never = measured.filter(item => item.snapshot.telemetry!.firstDamageTurn[item.owner] === null).length;
      const missing = d.count ? '' : 'Sin datos · ';
      return `${general ? '' : i ? 'B: ' : 'A: '}${missing}${metric === 'firstDamage' ? `Nunca causó daño: ${never}/${measured.length} medidos · cobertura ${measured.length}/${items.length}` : `cobertura ${d.count}/${items.length}`}`;
    }).join(' | ');
    updateDistributionStats(metric, samples);
    const title = metric === 'firstDamage' ? 'Turno del primer daño al mago rival' : 'Presencia en el tablero';
    for (const [suffix, kind] of [['', 'mean'], ['-box', 'box'], ['-histogram', 'histogram']] as const) charts.update(`${metric}${suffix}`, kind, samples[0], samples[1] ?? [], names, title);
  }
  const rows = (s: typeof summaryA): [string, Distribution][] => [
    ['Turnos', s.turns], ['Criaturas invocadas', s.summoned], ['Criaturas propias destruidas', s.destroyed], ['Vida final', s.health], ['Cordura final', s.sanity], ['Rachas de victorias', s.winStreaks], ['Rachas de derrotas', s.lossStreaks],
    ...(['spells', 'equipment', 'scraps', 'discards'] as const).map(key => [metricLabels[key], s.cardActions[key]] as [string, Distribution]),
  ];
  const exactSummaries = splitMirrorStarts ? [first, second] : [summaryA, summaryB];
  exact.innerHTML = general ? `<h4>General</h4><div class="scroll"><table class="table table-sm"><thead><tr><th>Medida</th><th>n</th><th>Mín.</th><th>Máx.</th><th>Media</th><th>Mediana</th><th>Desv. est.</th><th>IQR</th></tr></thead><tbody>${metrics.map(metric => `<tr><th>${metricLabels[metric]}</th>${values(describe(sample(metric === 'turns' ? games : obsA, metric)))}</tr>`).join('')}</tbody></table></div>` : '<p>Las rachas siguen el orden programado y se interrumpen ante una partida incompleta. En las distribuciones de rachas, n cuenta rachas observadas, su longitud se mide en partidas y la racha actual se incluye una vez.</p>' + exactSummaries.map((s, i) => `<h4>${escape(names[i])}</h4><p>Victorias ${s.wins}/${s.completed}; racha máxima ${s.maxWinStreak} victorias, ${s.maxLossStreak} derrotas; racha actual ${s.currentStreak.count} ${s.currentStreak.kind === 'win' ? 'victorias' : s.currentStreak.kind === 'loss' ? 'derrotas' : 'sin racha'}.</p><div class="scroll"><table class="table table-sm"><thead><tr><th>Medida</th><th>n</th><th>Mín.</th><th>Máx.</th><th>Media</th><th>Mediana</th><th>Desv. est.</th><th>IQR</th></tr></thead><tbody>${rows(s).map(([name, dist]) => `<tr><th>${name}</th>${values(dist)}</tr>`).join('')}</tbody></table></div>`).join('');
}

function render() {
  const records = session.records;
  const count = (kind: string) => records.filter(record => record.status === kind).length;
  progress.max = session.total || 1; progress.value = records.length;
  el('#progress-percent').textContent = progressPercent(records.length, session.total);
  for (const [id, value] of Object.entries({ processed: records.length, completed: count('completed'), failed: count('failed'), total: session.total, limited: count('limited'), cancelled: count('cancelled') })) el(`#count-${id}`).textContent = String(value);
  el('#batch-seed').textContent = batch ? String(batch.config.seed) : '—';
  el('#batch-matchups').textContent = batch ? batch.config.bots ? batch.config.bots.map(label).join(' / ') : 'Todos los enfrentamientos' : '—';
  el('#batch-size').textContent = batch ? String(batch.config.gamesPerPair) : '—';
  el('#batch-workers').textContent = !session.running || batchWorkers === undefined ? '—' : String(batchWorkers);
  const incompatible = !!batch && !supportsLabRevision(batch.revision);
  status.textContent = session.problem ? `Simulación detenida${memoryOnly ? ' (sin guardar)' : ''}: ${session.problem}` : incompatible ? `El motor cambió (versión guardada ${batch!.revision}). Puedes consultar los resultados; límpialos para iniciar otra tanda.` : session.cancelling ? `Cancelando simulación; conservando resultados procesados${memoryOnly ? ' sin guardar' : ''}.` : pausing ? 'Pausando simulación; conservando resultados guardados.' : session.running ? memoryOnly ? 'Simulación en curso (sin guardar). Se perderá al recargar.' : 'Simulación en curso. El avance se guarda automáticamente.' : loading || worker ? 'Cargando la tanda guardada…' : memoryOnly ? 'Resultados sin guardar. Se perderán al recargar y no se pueden reanudar.' : batch?.state === 'finished' ? 'Tanda finalizada. Resultados guardados en este navegador.' : batch?.state === 'cancelled' ? 'Tanda cancelada. Resultados parciales guardados en este navegador.' : batch?.state === 'pending' ? resumable ? paused ? 'Tanda pausada. Puedes continuar desde el último resultado guardado.' : 'Tanda sin finalizar. Puedes continuar desde el último resultado guardado.' : 'Esta tanda guardada no se puede continuar. Puedes limpiar los resultados.' : 'Configura una simulación para comenzar.';
  const stateLabel = loading ? 'Cargando' : session.problem ? 'Error' : session.cancelling ? 'Cancelando' : pausing ? 'Pausando' : session.running ? 'En curso' : worker ? 'Cargando' : incompatible ? 'No disponible' : batch?.state === 'cancelled' ? 'Cancelada' : batch?.state === 'finished' ? 'Finalizada' : batch ? resumable ? 'Pausada' : 'No disponible' : 'Sin tanda';
  el('#batch-state').textContent = `Estado: ${stateLabel}${memoryOnly && (batch || session.running || session.problem) ? ' (sin guardar)' : ''}`;
  current.textContent = session.current ? `Partida ${session.current.index + 1}: ${label(session.current.bots[0])} (sur) vs ${label(session.current.bots[1])} (norte), semilla ${session.current.seed}${session.snapshot ? ` · turno ${session.snapshot.turns}, acciones ${session.snapshot.actions}` : ''}` : '';
  const focused = document.activeElement;
  const canCancelPaused = !session.running && !!batch && !memoryOnly && resumable;
  const showCancel = session.running || canCancelPaused;
  start.hidden = showCancel;
  cancel.hidden = !showCancel;
  cancel.disabled = loading || (!!worker && !session.running) || !!session.cancelling || pausing;
  pause.hidden = !session.running || memoryOnly;
  pause.disabled = !session.running || memoryOnly || !!session.cancelling || pausing;
  start.disabled = loading || !!worker || incompatible || !!storedBatchId || !!batch;
  mode.disabled = size.disabled = seedInput.disabled = !setupEditable();
  syncBotSelectors();
  workers.disabled = !setupEditable() && !(canCancelPaused && !loading && !worker && !incompatible);
  clear.disabled = loading || !!worker || session.running || !batch || resumable;
  resume.hidden = !canCancelPaused;
  resume.disabled = loading || !!worker || incompatible;
  if (focused === start && start.hidden && !cancel.disabled) cancel.focus();
  else if (focused === cancel && cancel.hidden) { if (!start.disabled) start.focus(); else if (!clear.disabled) clear.focus(); }
  else if (focused === pause && pause.hidden && !resume.hidden && !resume.disabled) resume.focus();
  else if (focused === resume && resume.hidden && !pause.hidden && !pause.disabled) pause.focus();
  failures.innerHTML = records.filter(r => r.status !== 'completed').map(r => `<li>Partida ${r.index + 1}: ${escape(label(r.bots[0]))} (sur) vs ${escape(label(r.bots[1]))} (norte), semilla ${r.seed} · ${r.status === 'failed' ? 'Fallida' : r.status === 'limited' ? 'Limitada' : 'Cancelada'}${r.error ? `: ${escape(r.error)}` : ''}${r.snapshot ? ` · turno ${r.snapshot.turns}, acciones ${r.snapshot.actions}, vida ${r.snapshot.players.map(p => p.health).join(' / ')}, cordura ${r.snapshot.players.map(p => p.sanity).join(' / ')}` : ' · sin estado disponible'}</li>`).join('');
  failures.innerHTML = failures.innerHTML ? `<ul>${failures.innerHTML}</ul>` : '<p>No hay partidas incompletas.</p>';
  renderTiming();
  try { dashboard(); }
  catch (error) {
    if (!incompatible) throw error;
    matrix.textContent = ''; scopeKey = ''; comparisonKey = ''; exact.textContent = '';
    results.textContent = `Resultados guardados: ${records.map(record => `${record.index + 1}: ${record.bots.join(' / ')}, semilla ${record.seed}, ${record.status}`).join('; ')}`;
  }
}
function duration(ms: number) {
  const seconds = Math.floor(ms / 1000);
  if (!seconds) return ms ? '< 1 s' : '0 s';
  const hours = Math.floor(seconds / 3600), minutes = Math.floor(seconds / 60) % 60;
  return [hours ? `${hours} h` : '', hours || minutes ? `${minutes} min` : '', `${seconds % 60} s`].filter(Boolean).join(' ');
}
function renderTiming() {
  const timing = batch?.timing;
  const runningMs = segmentStarted === undefined ? 0 : performance.now() - segmentStarted;
  const elapsed = timing ? timing.elapsedMs + runningMs : null;
  const measured = elapsed !== null && elapsed > 0 && timedGames > 0;
  const attempts = session.records.length - segmentFirstIndex, remaining = session.total - session.records.length;
  elapsedLabel.textContent = batch?.state === 'finished' && !timing?.firstIndex ? 'Duración total' : 'Tiempo transcurrido';
  elapsedValue.textContent = elapsed === null ? '—' : duration(elapsed);
  etaValue.textContent = session.running && !session.cancelling && remaining > 0 ? attempts > 0 && runningMs > 0 ? `≈ ${duration(runningMs * remaining / attempts)}` : 'Calculando…' : '—';
  gamesRate.textContent = measured ? number(timedGames * 60000 / elapsed) : '—';
  turnsRate.textContent = measured ? number(timedTurns * 60000 / elapsed) : '—';
  timingNote.textContent = timing?.firstIndex ? `Medición desde la partida ${timing.firstIndex + 1}.` : 'Esta tanda se guardó sin datos de tiempo.';
  timingNote.hidden = !batch || (timing !== undefined && timing.firstIndex === 0);
}
function countTimed(record: MatchRecord) {
  if (batch?.timing && record.index >= batch.timing.firstIndex && record.status === 'completed' && record.snapshot) { timedGames++; timedTurns += record.snapshot.turns; }
}
function isResumable(saved: SavedLab): boolean {
  if (!supportsLabRevision(saved.batch.revision) || saved.batch.state !== 'pending') return false;
  try { return canResumeLab(saved, planBatch(saved.batch.config, true)); } catch { return false; }
}
function restore(saved?: SavedLab, running = false, volatile = false) {
  memoryOnly = volatile;
  pausing = paused = false;
  if (!volatile) storedBatchId = saved?.batch.id;
  batch = saved?.batch;
  resumable = false;
  if (saved && !volatile) resumable = isResumable(saved);
  paused = !running && resumable;
  batchWorkers = undefined;
  session = { ...beginSession(session.generation + 1, batch?.total ?? 0), running, records: saved?.records ?? [] };
  timedGames = timedTurns = 0;
  for (const record of session.records) countTimed(record);
  syncScope();
  if (batch) {
    seedInput.value = String(batch.config.seed);
    const size = form.elements.namedItem('size') as HTMLSelectElement;
    if ([...size.options].some(option => Number(option.value) === batch!.config.gamesPerPair)) size.value = String(batch.config.gamesPerPair);
    if (batch.config.bots && batch.config.bots.every(bot => BOT_DIFFICULTIES.some(item => item.id === bot))) {
      mode.value = 'pair'; [botA.value, botB.value] = batch.config.bots; selectPair(...batch.config.bots);
    } else { mode.value = 'all'; pairSelect.value = 'general'; }
    syncBotSelectors();
    updateSizeOptions();
  }
}
async function restoreFromDisk(problem?: string) {
  loading = true; render();
  try { restore(await withLabDatabase(readLab)); session.problem = problem; }
  catch (error) { session.problem = error instanceof Error ? error.message : 'No se pudo consultar el avance guardado.'; }
  finally { loading = false; render(); }
}
function closeWorker() {
  if (timer) clearTimeout(timer);
  if (timingTimer) clearInterval(timingTimer);
  timingTimer = segmentStarted = undefined;
  worker?.terminate(); worker = undefined;
}
function stop(reason: string) {
  closeWorker(); pausing = false; session = { ...session, running: false, cancelling: false, current: undefined, snapshot: undefined };
  if (memoryOnly) { session.problem = reason; render(); } else void restoreFromDisk(reason);
}
function armTimeout(instance: Worker) {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => { if (worker === instance) stop('El proceso dejó de responder.'); }, 120000);
}
function run(command: LabCommand) {
  if (loading || worker || (batch && !supportsLabRevision(batch.revision))) return;
  try {
    const instance = new Worker(new URL('./game/simulation.worker.ts', import.meta.url), { type: 'module' });
    worker = instance; session.problem = undefined;
    instance.onmessage = ({ data }: MessageEvent<LabMessage>) => {
      if (worker !== instance) return;
      if (data.type === 'error') { stop(data.error); return; }
      if (data.type === 'ready') {
        restore(data.saved, true, data.memoryOnly); batchWorkers = data.workers; segmentStarted = performance.now(); segmentFirstIndex = session.records.length;
        timingTimer = setInterval(renderTiming, 1000); armTimeout(instance); render(); return;
      }
      if (data.type === 'result') countTimed(data.record);
      session = receive(session, session.generation, data);
      if (data.type === 'done') { paused = pausing && data.state === 'pending'; pausing = false; batch = { ...batch!, state: data.state, timing: data.timing }; resumable = !memoryOnly && isResumable({ batch, records: session.records }); closeWorker(); scheduleRender(true); }
      else { armTimeout(instance); if (data.type === 'progress') current.textContent = session.current ? `Partida ${session.current.index + 1}: ${label(session.current.bots[0])} (sur) vs ${label(session.current.bots[1])} (norte), semilla ${session.current.seed} · turno ${data.snapshot.turns}, acciones ${data.snapshot.actions}` : ''; else scheduleRender(false); }
    };
    instance.onerror = event => { if (worker === instance) stop(`Error del proceso: ${event.message}`); };
    instance.onmessageerror = () => { if (worker === instance) stop('No se pudo leer la respuesta del proceso.'); };
    armTimeout(instance); instance.postMessage({ ...command, workers: Number(workers.value || automaticWorkers) } satisfies LabCommand); render();
  } catch (error) { stop(error instanceof Error ? error.message : 'No se pudo iniciar la simulación.'); }
}
form.addEventListener('submit', event => {
  event.preventDefault();
  if (loading || worker || storedBatchId || batch) return;
  const data = new FormData(form);
  const seed = data.get('seed');
  const config: BatchConfig = { gamesPerPair: Number(data.get('size')) as BatchConfig['gamesPerPair'], seed: Number(seed), ...(data.get('mode') === 'pair' ? { bots: [botA.value as BotDifficulty, botB.value as BotDifficulty] } : {}) };
  try { batchAttempts(config); } catch (error) { session.problem = error instanceof Error ? error.message : 'No se pudo iniciar la simulación.'; render(); return; }
  if (seed === '') config.seed = crypto.getRandomValues(new Uint32Array(1))[0];
  run({ type: 'start', config });
});
const resumeDialog = el<HTMLDialogElement>('#resume-dialog');
resume.addEventListener('click', () => {
  if (loading || worker || !batch || memoryOnly || !resumable || !supportsLabRevision(batch.revision) || resumeDialog.open) return;
  const expected = batch.id;
  resumeDialog.returnValue = '';
  resumeDialog.addEventListener('close', () => {
    if (resumeDialog.returnValue === 'resume' && !loading && !worker && batch?.id === expected && !memoryOnly && resumable) run({ type: 'resume', expected });
  }, { once: true });
  resumeDialog.showModal();
});
const clearDialog = el<HTMLDialogElement>('#clear-dialog');
clear.addEventListener('click', () => {
  if (loading || worker || session.running || !batch || resumable || clearDialog.open) return;
  const expected = JSON.stringify({ batch, records: session.records }), volatile = memoryOnly;
  el('#clear-title').textContent = volatile ? '¿Borrar los resultados sin guardar?' : '¿Borrar la última tanda guardada?';
  clearDialog.returnValue = '';
  clearDialog.addEventListener('close', () => {
    if (clearDialog.returnValue !== 'clear' || loading || worker || session.running || memoryOnly !== volatile) return;
    if (volatile) {
      if (!batch || JSON.stringify({ batch, records: session.records }) !== expected) return;
      restore(undefined, false, true); memoryOnly = false; seedInput.value = ''; render();
    } else void clearBatch(expected);
  }, { once: true });
  clearDialog.showModal();
});
async function clearBatch(expected: string) {
  loading = true; render();
  try {
    await exclusiveLab(() => withLabDatabase(async db => {
      const saved = await readLab(db);
      if (!saved || JSON.stringify(saved) !== expected) throw new Error('La tanda guardada cambió en otra pestaña.');
      if (isResumable(saved)) throw new Error('La tanda guardada se puede continuar; cancélala antes de limpiar.');
      await writeLab(db, { replace: true });
    }));
    restore(); seedInput.value = ''; loading = false; render();
  } catch (error) { await restoreFromDisk(error instanceof Error ? error.message : 'No se pudieron borrar los resultados.'); }
}
cancel.addEventListener('click', () => {
  if (loading || session.cancelling || pausing) return;
  if (worker && session.running) {
    session = requestCancel(session);
    worker.postMessage({ type: 'cancel' });
    render();
  } else if (!worker && batch && !memoryOnly && resumable) {
    void cancelPaused(batch.id);
  }
});
async function cancelPaused(expected: string) {
  loading = true; render();
  try {
    await exclusiveLab(() => withLabDatabase(async db => {
      const saved = await readLab(db);
      if (!saved || saved.batch.id !== expected) throw new Error('La tanda guardada cambió en otra pestaña.');
      if (!isResumable(saved)) throw new Error('La tanda guardada no se puede cancelar.');
      await writeLab(db, { batch: { ...saved.batch, state: 'cancelled' } });
    }));
    await restoreFromDisk();
  } catch (error) { await restoreFromDisk(error instanceof Error ? error.message : 'No se pudo cancelar la tanda.'); }
}
pause.addEventListener('click', () => {
  if (!worker || !session.running || memoryOnly || session.cancelling || pausing) return;
  pausing = true;
  worker.postMessage({ type: 'pause' });
  render();
});
for (const select of [starts, pairSelect]) select.addEventListener('change', render);
matrix.addEventListener('click', event => { const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button[data-pair]'); if (button) { selectPair(button.dataset.a as BotDifficulty, button.dataset.b as BotDifficulty); render(); } });
let pendingRender: ReturnType<typeof setTimeout> | undefined;
function scheduleRender(immediate: boolean) {
  if (immediate) { if (pendingRender) clearTimeout(pendingRender); pendingRender = undefined; render(); }
  else if (!pendingRender) pendingRender = setTimeout(() => { pendingRender = undefined; render(); }, 250);
}
window.addEventListener('pagehide', () => charts.clear());
window.addEventListener('pageshow', event => { if (event.persisted) { if (worker || memoryOnly) render(); else void restoreFromDisk(); } });
void restoreFromDisk();
