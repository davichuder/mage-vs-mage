import './lab.css';
import { BOT_DIFFICULTIES } from './game/bots.ts';
import type { BotDifficulty } from './game/bots.ts';
import { planBatch, summarizeBot } from './game/simulation.ts';
import type { BatchConfig } from './game/simulation.ts';
import type { Distribution } from './game/statistics.ts';
import { PLAYABLE_CARD_BY_ID as CARDS } from './game/cards.ts';
import { chartSVG, matrixCell, observations, orientPair } from './game/lab-data.ts';
import { beginSession, interrupt, receive, requestCancel } from './game/batch-session.ts';
import type { BatchMessage, Session } from './game/batch-session.ts';

const el = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const form = el<HTMLFormElement>('#setup');
const cancel = el<HTMLButtonElement>('#cancel');
const side = el<HTMLSelectElement>('#side'), starts = el<HTMLSelectElement>('#starts');
const status = el<HTMLElement>('#status'), counts = el<HTMLElement>('#counts'), current = el<HTMLElement>('#current');
const results = el<HTMLElement>('#results'), failures = el<HTMLElement>('#failures'), progress = el<HTMLProgressElement>('#progress');
const matrix = el<HTMLElement>('#matrix'), exact = el<HTMLElement>('#exact');
const pairSelect = el<HTMLSelectElement>('#pair'), metricSelect = el<HTMLSelectElement>('#metric');
const botA = form.elements.namedItem('botA') as HTMLSelectElement, botB = form.elements.namedItem('botB') as HTMLSelectElement;
const mode = form.elements.namedItem('mode') as HTMLSelectElement;
const syncBotSelectors = () => { botA.disabled = botB.disabled = mode.value !== 'pair'; };
mode.addEventListener('change', syncBotSelectors);
syncBotSelectors();
for (const bot of BOT_DIFFICULTIES) for (const select of [botA, botB]) select.add(new Option(bot.label, bot.id));
botB.value = 'medium';
let session: Session = { generation: 0, total: 0, running: false, records: [] };
const pairs = BOT_DIFFICULTIES.flatMap((a, i) => BOT_DIFFICULTIES.slice(i).map(b => [a.id, b.id] as [BotDifficulty, BotDifficulty]));
const pairIndex = (a: BotDifficulty, b: BotDifficulty) => pairs.findIndex(pair => (pair[0] === a && pair[1] === b) || (pair[0] === b && pair[1] === a));
let worker: Worker | undefined, timer: ReturnType<typeof setTimeout> | undefined;
const label = (id: BotDifficulty) => BOT_DIFFICULTIES.find(bot => bot.id === id)?.label ?? id;
const escape = (value: string) => value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
const number = (value: number | null) => value === null ? '—' : value.toLocaleString('es', { maximumFractionDigits: 2 });
const percent = (value: number | null) => value === null ? '—' : `${number(value * 100)} %`;
const values = (d: Distribution) => [d.count, d.min, d.max, d.mean, d.median, d.std, d.iqr].map(number).map(n => `<td>${n}</td>`).join('');
for (const [i, [a, b]] of pairs.entries()) pairSelect.add(new Option(`A: ${label(a)} vs B: ${label(b)}`, String(i)));
function selectPair(a: BotDifficulty, b: BotDifficulty) {
  const index = orientPair(pairs, a, b);
  pairSelect.options[index].text = `A: ${label(a)} vs B: ${label(b)}`;
  pairSelect.value = String(index);
}
const metricLabels = {
  turns: 'Turnos de partida', summoned: 'Criaturas invocadas', destroyed: 'Criaturas propias destruidas', health: 'Vida final', sanity: 'Cordura final',
  spells: 'Hechizos lanzados', equipment: 'Armamentos jugados', scraps: 'Desguaces', discards: 'Descartes de limpieza',
  spells10: 'Hechizos por 10 turnos propios', equipment10: 'Armamentos por 10 turnos propios', scraps10: 'Desguaces por 10 turnos propios', discards10: 'Descartes por 10 turnos propios',
} as const;
type Metric = keyof typeof metricLabels;
for (const [id, text] of Object.entries(metricLabels)) metricSelect.add(new Option(text, id));

function dashboard() {
  const records = session.records;
  matrix.innerHTML = `<table class="table table-sm matrix"><thead><tr><th>Bot / rival</th>${BOT_DIFFICULTIES.map(bot => `<th>${escape(bot.label)}</th>`).join('')}</tr></thead><tbody>${BOT_DIFFICULTIES.map(a => `<tr><th>${escape(a.label)}</th>${BOT_DIFFICULTIES.map(b => {
    const cell = matrixCell(records, a.id, b.id), index = pairIndex(a.id, b.id);
    return `<td><button type="button" data-pair="${index}" data-a="${a.id}" data-b="${b.id}">${cell.count ? percent(cell.wins / cell.count) : '—'} <small>(${cell.wins}/${cell.count})</small></button></td>`;
  }).join('')}</tr>`).join('')}</tbody></table>`;
  const [a, b] = pairs[Number(pairSelect.value)] ?? pairs[0];
  const position = side.value ? Number(side.value) as 0 | 1 : undefined;
  const beginning = starts.value ? starts.value === 'yes' : undefined;
  const mirror = a === b;
  const filterA = { opponent: b, ...(position !== undefined ? { side: position } : {}), ...(beginning !== undefined ? { starts: beginning } : {}) };
  const filterB = { opponent: a, ...(position !== undefined ? { side: (1 - position) as 0 | 1 } : {}), ...(beginning !== undefined ? { starts: !beginning } : {}) };
  const summaryA = summarizeBot(records, a, filterA), summaryB = summarizeBot(records, b, filterB);
  const first = summarizeBot(records, a, { opponent: b, ...(position !== undefined ? { side: position } : {}), starts: true });
  const second = summarizeBot(records, a, { opponent: b, ...(position !== undefined ? { side: position } : {}), starts: false });
  const splitMirrorStarts = mirror && beginning === undefined && position === undefined;
  const chartA = splitMirrorStarts ? { ...filterA, starts: true } : filterA;
  const chartB = splitMirrorStarts ? { ...filterB, starts: false } : filterB;
  const obsA = observations(records, a, b, chartA), obsB = observations(records, b, a, chartB);
  const nameA = mirror ? `${label(a)} (comienza)` : label(a), nameB = mirror ? `${label(b)} (responde)` : label(b);
  const names = mirror && beginning !== undefined ? [`${label(a)} (${beginning ? 'comienza' : 'responde'})`, `${label(b)} (${beginning ? 'responde' : 'comienza'})`]
    : mirror && position !== undefined ? [`${label(a)} (${position === 0 ? 'sur' : 'norte'})`, `${label(b)} (${position === 0 ? 'norte' : 'sur'})`] : [nameA, nameB];
  const metric = metricSelect.value as Metric;
  const sample = (items: typeof obsA) => items.flatMap(({ snapshot, player }) => {
    if (metric === 'turns') return [snapshot.turns];
    if (metric === 'summoned' || metric === 'destroyed' || metric === 'health' || metric === 'sanity') return [player[metric]];
    const key = metric.replace(/10$/, '') as 'spells' | 'equipment' | 'scraps' | 'discards';
    if (!player.cardActions || (metric.endsWith('10') && !player.turns)) return [];
    return [player.cardActions[key] * (metric.endsWith('10') ? 10 / player.turns : 1)];
  });
  const cumulative = (items: typeof obsA) => { let wins = 0; return items.map((item, i) => (wins += Number(item.won)) / (i + 1)); };
  const aValues = sample(obsA), bValues = sample(obsB);
  const top = (s: typeof summaryA) => (['creature', 'spell', 'equipment'] as const).map(kind => {
    const title = { creature: 'Criaturas', spell: 'Hechizos', equipment: 'Armamento' }[kind];
    return `<li>${title}: ${s.cardActions.top[kind].map(item => `${escape(CARDS[item.id].name)} ${item.count}`).join(', ') || '—'} (n=${s.cardActions.observations} jugadores-partida observados)</li>`;
  }).join('');
  results.innerHTML = `<article class="comparison"><h3>${escape(label(a))} contra ${escape(label(b))}</h3><p>Vista filtrada: ${escape(label(a))} ${summaryA.wins}/${summaryA.completed} (${percent(summaryA.winRate)}) · ${escape(label(b))} ${summaryB.wins}/${summaryB.completed} (${percent(summaryB.winRate)}). Muestras pequeñas y semillas emparejadas no prueban diferencias de habilidad.</p><p>${escape(label(a))}: al comenzar ${first.wins}/${first.completed} (${percent(first.winRate)}); al responder ${second.wins}/${second.completed} (${percent(second.winRate)}), con la posición seleccionada.</p>${mirror ? `<p>En el espejo general se agrupan ambos jugadores; ${splitMirrorStarts ? 'los gráficos comparan quien comienza con quien responde' : 'los gráficos comparan los dos jugadores filtrados'}.</p>` : ''}<h4>Evolución acumulada de victorias</h4>${chartSVG('line', cumulative(obsA), cumulative(obsB), names, 'Victorias acumuladas')}<h4>${escape(metricLabels[metric])}: caja y distribución</h4><div class="charts">${chartSVG('box', aValues, bValues, names, metricLabels[metric])}${chartSVG('histogram', aValues, bValues, names, metricLabels[metric])}</div><p>Las cajas muestran mínimo, cuartiles, mediana y máximo; las barras comparten intervalos y escala de frecuencia.</p><h4>Cartas más jugadas</h4><p>Conteos de acciones, no una medida de fuerza ni de daño.</p><div class="top-cards"><div><strong>${escape(label(a))}</strong><ul>${top(summaryA)}</ul></div><div><strong>${escape(label(b))}</strong><ul>${top(summaryB)}</ul></div></div></article>`;
  const rows = (s: typeof summaryA): [string, Distribution][] => [
    ['Turnos', s.turns], ['Criaturas invocadas', s.summoned], ['Criaturas propias destruidas', s.destroyed], ['Vida final', s.health], ['Cordura final', s.sanity], ['Rachas de victorias', s.winStreaks], ['Rachas de derrotas', s.lossStreaks],
    ...(['spells', 'equipment', 'scraps', 'discards'] as const).flatMap(key => [[metricLabels[key], s.cardActions[key]], [metricLabels[`${key}10`], s.cardActions.per10Turns[key]]] as [string, Distribution][]),
  ];
  const exactSummaries = splitMirrorStarts ? [first, second] : [summaryA, summaryB];
  exact.innerHTML = exactSummaries.map((s, i) => `<h4>${escape(names[i])}</h4><p>Victorias ${s.wins}/${s.completed}; racha máxima ${s.maxWinStreak} victorias, ${s.maxLossStreak} derrotas; racha actual ${s.currentStreak.count} ${s.currentStreak.kind === 'win' ? 'victorias' : s.currentStreak.kind === 'loss' ? 'derrotas' : 'sin racha'}.</p><div class="scroll"><table class="table table-sm"><thead><tr><th>Medida</th><th>n</th><th>Mín.</th><th>Máx.</th><th>Media</th><th>Mediana</th><th>Desv. est.</th><th>IQR</th></tr></thead><tbody>${rows(s).map(([name, dist]) => `<tr><th>${name}</th>${values(dist)}</tr>`).join('')}</tbody></table></div>`).join('');
}

function render() {
  const records = session.records;
  const count = (kind: string) => records.filter(record => record.status === kind).length;
  progress.max = session.total || 1; progress.value = records.length;
  counts.textContent = `Configuradas: ${session.total} · Procesadas: ${records.length} · Completadas: ${count('completed')} · Fallidas: ${count('failed')} · Limitadas: ${count('limited')} · Canceladas: ${count('cancelled')}`;
  status.textContent = session.problem ? `Simulación detenida: ${session.problem}` : session.cancelling ? 'Cancelando simulación; conservando resultados procesados.' : session.running ? 'Simulación en curso.' : session.total ? 'Simulación detenida o finalizada.' : 'Configura una simulación para comenzar.';
  current.textContent = session.current ? `Partida ${session.current.index + 1}: ${label(session.current.bots[0])} (sur) vs ${label(session.current.bots[1])} (norte), semilla ${session.current.seed}${session.snapshot ? ` · turno ${session.snapshot.turns}, acciones ${session.snapshot.actions}` : ''}` : '';
  cancel.disabled = !session.running || !!session.cancelling;
  (form.querySelector('button[type="submit"]') as HTMLButtonElement).disabled = session.running;
  failures.innerHTML = records.filter(r => r.status !== 'completed').map(r => `<li>Partida ${r.index + 1}: ${escape(label(r.bots[0]))} (sur) vs ${escape(label(r.bots[1]))} (norte), semilla ${r.seed} · ${r.status === 'failed' ? 'Fallida' : r.status === 'limited' ? 'Limitada' : 'Cancelada'}${r.error ? `: ${escape(r.error)}` : ''}${r.snapshot ? ` · turno ${r.snapshot.turns}, acciones ${r.snapshot.actions}, vida ${r.snapshot.players.map(p => p.health).join(' / ')}, cordura ${r.snapshot.players.map(p => p.sanity).join(' / ')}` : ' · sin estado disponible'}</li>`).join('');
  failures.innerHTML = failures.innerHTML ? `<ul>${failures.innerHTML}</ul>` : '<p>No hay partidas incompletas.</p>';
  dashboard();
}
function stop(reason: string) {
  if (timer) clearTimeout(timer);
  worker?.terminate(); worker = undefined;
  session = interrupt(session, reason); render();
}
function armTimeout(instance: Worker) {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => { if (worker === instance) stop('El proceso dejó de responder.'); }, 120000);
}
form.addEventListener('submit', event => {
  event.preventDefault();
  const data = new FormData(form);
  const config: BatchConfig = { gamesPerPair: Number(data.get('size')) as 30 | 96 | 384, seed: Number(data.get('seed')), ...(data.get('mode') === 'pair' ? { bots: [botA.value as BotDifficulty, botB.value as BotDifficulty] } : {}) };
  try {
    const jobs = planBatch(config);
    if (config.bots) selectPair(config.bots[0], config.bots[1]);
    session = beginSession(session.generation + 1, jobs.length);
    const generation = session.generation;
    const instance = new Worker(new URL('./game/simulation.worker.ts', import.meta.url), { type: 'module' });
    worker = instance;
    instance.onmessage = (event: MessageEvent<BatchMessage>) => {
      if (worker !== instance || session.generation !== generation) return;
      session = receive(session, generation, event.data);
      if (event.data.type === 'done' || event.data.type === 'error') { if (timer) clearTimeout(timer); instance.terminate(); worker = undefined; }
      else armTimeout(instance);
      if (event.data.type === 'progress') {
        current.textContent = session.current ? `Partida ${session.current.index + 1}: ${label(session.current.bots[0])} (sur) vs ${label(session.current.bots[1])} (norte), semilla ${session.current.seed} · turno ${event.data.snapshot.turns}, acciones ${event.data.snapshot.actions}` : '';
      } else scheduleRender(event.data.type === 'done' || event.data.type === 'error');
    };
    instance.onerror = event => { if (worker === instance) stop(`Error del proceso: ${event.message}`); };
    instance.onmessageerror = () => { if (worker === instance) stop('No se pudo leer la respuesta del proceso.'); };
    armTimeout(instance); instance.postMessage({ type: 'start', config }); render();
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'No se pudo iniciar la simulación.';
    if (session.running) stop(reason); else { session = { ...session, problem: reason }; render(); }
  }
});
cancel.addEventListener('click', () => {
  if (!worker || session.cancelling) return;
  session = requestCancel(session);
  worker.postMessage({ type: 'cancel' });
  render();
});
for (const select of [side, starts, pairSelect, metricSelect]) select.addEventListener('change', render);
matrix.addEventListener('click', event => { const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button[data-pair]'); if (button) { selectPair(button.dataset.a as BotDifficulty, button.dataset.b as BotDifficulty); render(); } });
render();
let pendingRender: ReturnType<typeof setTimeout> | undefined;
function scheduleRender(immediate: boolean) {
  if (immediate) { if (pendingRender) clearTimeout(pendingRender); pendingRender = undefined; render(); }
  else if (!pendingRender) pendingRender = setTimeout(() => { pendingRender = undefined; render(); }, 250);
}
