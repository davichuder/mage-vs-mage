import './style.css';
import { CARDS, LIVE_CARDS } from './game/cards.ts';
import { CARD_BY_ID } from './game/catalog.ts';
import { CARD_LORE, CARD_ORIGIN } from './game/card-lore.ts';
import { pieceGlyph } from './game/pieces.ts';
import { publicZone } from './game/public-zones.ts';
import type { AttackType, CardId } from './game/cards.ts';
import type { CardDefinition } from './game/catalog.ts';
import { createLiveGame, legalActions, decisionOwner, equippedItems, attackDamage, unitById, coordinate, remainingRes, row } from './game/engine.ts';
import type { Game, Owner, Action, Effect, Roll, Unit } from './game/engine.ts';
import { automaticAction, privateHandOwner, privateInsight, nextViewer } from './game/session.ts';
import { BOT_DIFFICULTIES, chooseBotAction, mediumObservation } from './game/bots.ts';
import type { BotDifficulty } from './game/bots.ts';
import { createMatchStats, matchSnapshot } from './game/statistics.ts';
import type { MatchStats } from './game/statistics.ts';
import { botForDecision, visibleHand, commitTransition, mayAdvance, botBusyInstruction, fallbackMessages } from './game/spectator.ts';
import { updateSpectatorView } from './game/spectator-controls.ts';

const app = document.querySelector<HTMLDivElement>('#app')!;
let game: Game | undefined;
let initialDeck: CardId[] = [];
let viewer: Owner | undefined;
let selectedCard: string | undefined;
let selectedUnit: string | undefined;
let castSource: number | undefined;
let attackType: AttackType | undefined;
let botTimer: ReturnType<typeof setTimeout> | undefined;
let botWorker: Worker | undefined;
let workerTimer: ReturnType<typeof setTimeout> | undefined;
let rollTimer: ReturnType<typeof setTimeout> | undefined;
let rollQueue: Roll[] = [];
let shownRoll: Roll | undefined;
let rollRevealed = false;
let initiativePresentation = false;
let message = '';
let fallbackNotice = '';
let localSetup = false;
let botSetup = false;
let botDifficulty: BotDifficulty = BOT_DIFFICULTIES[0].id;
let spectatorSetup = false;
let spectator = false;
let spectatorBots: [BotDifficulty, BotDifficulty] = [BOT_DIFFICULTIES[0].id, BOT_DIFFICULTIES[0].id];
let spectatorPaused = false;
let spectatorStep = false;
type SpectatorFrame = { game: Game; effect: string; message: string; fallback: string };
let spectatorHistory: SpectatorFrame[] = [];
let spectatorCursor = 0;
const spectatorSpeeds = [0.25, 0.5, 1, 2, 3, 4];
let spectatorSpeed = 2;
let stats: MatchStats | undefined;
let phaseNotice = false;
let effectNotice = '';
let attackTarget: string | undefined;
let rollAnimation: ReturnType<typeof setInterval> | undefined;
let foreground = '';
let returnFocusKey: string | undefined;

const names = { body: 'Cuerpo', mind: 'Mente', hybrid: 'Híbrida' };
const phaseNames = { recharge: 'Recarga', scrap: 'Desguazar', deploy: 'Despliegue', move: 'Maniobra', combat: 'Combate', discard: 'Limpieza', 'end-turn': 'Fin de turno', finished: 'Partida terminada' };
const effectNames: Record<Effect, string> = { push: 'Empuje', bleed: 'Hemorragia', rend: 'Hendidura', amnesia: 'Amnesia', vertigo: 'Vértigo', delirium: 'Delirio', anchor: 'Anclaje', overstimulate: 'Sobreestimulación', bloodlust: 'Sed de sangre', 'purifying-flame': 'Llama purificadora', guard: 'Guardia', scapegoat: 'Chivo expiatorio', 'knights-promise': 'Promesa de los Caballeros', spotlight: 'Centro de atención', 'false-promise': 'Falsa promesa' };
const effectHelp: Record<Effect, string> = {
  push: 'Desplaza una casilla hacia la Retaguardia de su dueño. No provoca oportunidad.',
  bleed: 'Su próximo movimiento voluntario en su próximo turno causa 1 de daño, incluso Astral. No se acumula.',
  rend: 'Reduce su RES máxima en 1; conserva el daño recibido y puede destruirla. Se acumula.',
  amnesia: 'El Mago atacado descarta una carta aleatoria de su mano.',
  vertigo: 'Impide moverse, atacar y dar oportunidad hasta terminar su próximo turno.',
  delirium: 'Pierde 2 de Cordura al inicio de sus próximos dos turnos. Reaplicarlo renueva, no acumula.',
  anchor: 'Impide el movimiento Astral durante la próxima Maniobra; Astral innato pasa a MOV 1.',
  overstimulate: 'Aumenta en 1 el MOV normal durante la próxima Maniobra propia.',
  bloodlust: 'Suma 1 al primer ataque ordinario del próximo turno propio; no se acumula.',
  'purifying-flame': 'Con al menos 3 RES, paga 2 RES y recupera 1 al inicio de los próximos tres turnos propios, hasta su máximo, antes de Delirio y de robar. No se acumula. Ejemplo: activa con 3 RES y queda con 1; al inicio de su próximo turno sube a 2 antes de Delirio y de robar. Si después recibe 2 de daño, se destruye inmediatamente; una curación pendiente no la salva.',
  guard: 'Hasta el inicio del próximo turno propio, reduce en 1 el primer golpe directo de daño positivo.',
  scapegoat: 'Hasta el inicio del próximo turno propio, transfiere el primer golpe directo positivo a una criatura adyacente distinta del atacante. Prioridad: mayor RES restante, menor ATQ impreso y casilla menor.',
  'knights-promise': 'Hasta el inicio del próximo turno propio, transfiere 1 del primer golpe directo positivo a cada aliado adyacente, por orden de casilla; recibe el resto.',
  spotlight: 'Hasta el inicio del próximo turno propio, intercepta ataques directos contra criaturas aliadas de enemigos adyacentes si es objetivo legal. Recibe +1 de daño directo positivo después de defensas.',
  'false-promise': 'Hasta el final del próximo turno propio, sobrevive al primer daño letal con 1 RES y queda Condenada. Otro daño letal la destruye; al final del primer turno propio iniciado después de quedar Condenada se destruye aunque se cure.',
};
const escape = (value: string | number) => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

function glyph(card?: CardDefinition, large = false): string {
  const family = card?.family ?? 'hybrid';
  const shape = family === 'body'
    ? '<path d="M32 8 54 48H10Z"/><path d="M21 39h22M32 17v28"/>'
    : family === 'mind'
      ? '<path d="M5 32q27-34 54 0Q32 66 5 32Z"/><circle cx="32" cy="32" r="11"/><path d="M32 9v7m0 32v7"/>'
      : '<path d="m32 5 24 42H8Z"/><circle cx="32" cy="33" r="15"/><path d="M32 18v30M17 33h30"/>';
  return `<svg class="sigil ${family}${large ? ' sigil-large' : ''}" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">${shape}</svg>`;
}

function cost(card: CardDefinition): string {
  return `<span class="cost" aria-label="Costo: ${card.matter} Materia y ${card.focus} Foco">${card.matter ? `<span class="matter-dot">${card.matter} M</span>` : ''}${card.focus ? `<span class="focus-dot">${card.focus} F</span>` : ''}</span>`;
}

function icon(kind: 'attack' | 'move' | 'blocked' | 'heart' | 'sword' | 'brain' | Effect): string {
  if (kind === 'anchor' || kind === 'overstimulate') kind = 'move';
  if (kind === 'bloodlust') kind = 'sword';
  const paths = {
    attack: '<path d="m4 3 7 7-3 3-7-7V3h3Zm16 0-7 7 3 3 7-7V3h-3ZM4 20l5-5m6 0 5 5M3 15l6 6m6 0 6-6"/>',
    move: '<path d="M12 2v20M2 12h20M8 6l4-4 4 4M8 18l4 4 4-4M6 8l-4 4 4 4m12-8 4 4-4 4"/>',
    blocked: '<circle cx="12" cy="12" r="9"/><path d="m6 6 12 12"/>',
    heart: '<path d="M12 21 3 12C-3 4 7-1 12 6c5-7 15-2 9 6Z"/>',
    'purifying-flame': '<path d="M12 2c1 5-4 6-4 10-1-1-2-2-2-4-4 5-3 13 6 14 8 0 11-8 5-14 0 4-2 5-3 6 0-3-1-5-2-6Z"/>',
    guard: '<path d="M12 2 4 5v6c0 5 3 8 8 11 5-3 8-6 8-11V5Z"/><path d="m8 12 3 3 5-6"/>',
    scapegoat: '<circle cx="5" cy="12" r="3"/><circle cx="19" cy="12" r="3"/><path d="M8 12h8m-3-3 3 3-3 3"/>',
    'knights-promise': '<circle cx="12" cy="4" r="2"/><circle cx="5" cy="20" r="2"/><circle cx="19" cy="20" r="2"/><path d="M12 6v5M5 18v-3l7-4 7 4v3"/>',
    spotlight: '<path d="M9 3h6l2 5-5 3-5-3 2-5Zm3 8L3 21h18L12 11Z"/>',
    'false-promise': '<path d="M5 2h14M5 22h14M7 2c0 6 2 7 5 10-3 3-5 4-5 10m10-20c0 6-2 7-5 10 3 3 5 4 5 10M9 19h6"/>',
    sword: '<path d="m6 14 11-11h4v4L10 18M4 12l8 8M3 21l5-5"/>',
    brain: '<path d="M12 5c-2-4-7-2-7 2-3 1-3 5-1 6-2 3 0 6 3 6 1 3 4 3 5 1 1 2 4 2 5-1 3 0 5-3 3-6 2-1 2-5-1-6 0-4-5-6-7-2Zm0 0v15M7 9c2 0 3 1 3 3m7-3c-2 0-3 1-3 3"/>',
    vertigo: '<path d="M12 12c-2-2 1-4 3-2 3 3-1 7-4 6-5-1-5-8-1-10 6-4 12 2 10 8-2 7-12 9-16 3"/>',
    bleed: '<path d="M12 2C9 7 5 11 5 15a7 7 0 0 0 14 0c0-4-4-8-7-13Z"/>',
    rend: '<path d="M12 2 4 5v6c0 5 3 8 8 11 5-3 8-6 8-11V5l-8-3Zm1 3-3 5 4 1-3 5"/>',
    push: '<path d="M3 8h10M3 12h13M3 16h10m1-9 5 5-5 5"/>',
    amnesia: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 12h6"/>',
    delirium: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Zm7-2 3-2-1 4 4-1-3 5"/>',
  };
  return `<svg class="status-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[kind]}</svg>`;
}

function effectIcon(effect: Effect, detail = '', description = effectHelp[effect]): string {
  const label = `${effectNames[effect]}: ${description}${detail ? ` ${detail}` : ''}`;
  return `<span class="effect-icon" data-effect-icon="${effect}" title="${escape(label)}" aria-label="${escape(label)}">${icon(effect)}${detail ? `<b>${escape(detail)}</b>` : ''}</span>`;
}

function cardStats(card: CardDefinition): string {
  if (card.kind !== 'creature') return `<span>${card.kind === 'equipment' ? 'Equipamiento' : 'Hechizo inmediato'}</span>`;
  return `<span title="Ataque ${card.attack === 'mental' ? 'mental' : 'físico'}">${icon(card.attack === 'mental' ? 'brain' : 'sword')} ATK <b>${card.atk}</b></span><span title="Resistencia">${icon('heart')} RES <b>${card.res}</b></span><span title="Movimiento">MOV <b>${card.mov === 'astral' ? 'Astral' : card.mov}</b></span>`;
}

function cardEffects(card: CardDefinition): string {
  if (card.kind !== 'creature') return '';
  if (card.attackEffect) {
    const conditions: Record<Effect, string> = {
      anchor: 'Requiere una criatura enemiga objetivo que sobreviva al daño.',
      push: 'Requiere una criatura objetivo superviviente sin inmunidad y una casilla libre hacia su Retaguardia.',
      bleed: 'Requiere una criatura objetivo superviviente sin inmunidad a Hemorragia.',
      rend: 'Requiere una criatura objetivo superviviente.',
      vertigo: 'Requiere una criatura objetivo superviviente sin inmunidad a Vértigo.',
      amnesia: 'Requiere atacar al Mago enemigo y que tenga cartas en la mano.',
      delirium: 'Requiere atacar al Mago enemigo.',
      overstimulate: 'Se aplica al atacante si sobrevive.', bloodlust: 'Se aplica al atacante si sobrevive.',
      'purifying-flame': 'El atacante debe sobrevivir con al menos 3 RES y no tener Llama purificadora activa.',
      guard: 'Se aplica al atacante si sobrevive.', scapegoat: 'Se aplica al atacante si sobrevive.',
      'knights-promise': 'Se aplica al atacante si sobrevive.', spotlight: 'Se aplica al atacante si sobrevive.',
      'false-promise': 'El atacante debe sobrevivir y no estar Condenado.',
    };
    return `<details class="card-effects"><summary>Efectos de ataque y condiciones</summary><p>Con 4–5: ${effectNames[card.attackEffect]}. Requiere un ataque no esquivado que no sea repetición de cadena y que la partida continúe; el atacante debe sobrevivir. ${conditions[card.attackEffect]} Un 6 es crítico, sin efecto impreso.</p><p>${effectHelp[card.attackEffect]}</p></details>`;
  }
  const effects: Effect[] = card.attack === 'physical' ? ['push', 'bleed', 'rend'] : ['vertigo', 'amnesia', 'delirium'];
  return `<details class="card-effects"><summary>Efectos de ataque y condiciones</summary><p>Con 3–5, elige un efecto válido: físicos contra criaturas; Vértigo contra criaturas; Amnesia o Delirio contra el Mago. Un 6 es crítico, sin efecto normal.</p>${effects.map(effect => `<p><b>${effectNames[effect]}.</b> ${effectHelp[effect]}</p>`).join('')}</details>`;
}

function unitAttack(unit: Unit): string {
  const card = CARD_BY_ID[unit.card.id];
  const types: AttackType[] = equippedItems(unit).some(item => item.id === 'H02') ? ['physical', 'mental'] : [card.attack!];
  const values = types.map(type => {
    const damage = attackDamage(unit, undefined, type, false);
    return `${types.length > 1 ? `ataque ${type === 'physical' ? 'físico' : 'mental'}: ` : ''}físico: ${damage.physical}, mental: ${damage.mental}`;
  });
  return `ATK normal sin objetivo (${values.join(' · ')}), antes de defensas y evasión${unit.mirrorAttack ? '; Espejo del Agravio: el ATK base depende del objetivo' : ''}.`;
}

function statusDeadline(unit: Unit, deadline: number): string {
  const turns = game!.players[unit.owner].turns;
  return game!.active === unit.owner && deadline <= turns && game!.phase !== 'discard'
    ? 'hasta la limpieza de este turno' : 'hasta la limpieza de su próximo turno propio';
}

function unitStatusHelp(unit: Unit, effect: 'vertigo' | 'bleed'): string {
  return effect === 'vertigo'
    ? `Impide moverse, atacar y dar oportunidad ${statusDeadline(unit, unit.stunUntil!)}.`
    : `Causa 1 de daño en su próximo movimiento voluntario durante el turno indicado, incluso Astral; no se acumula: ${statusDeadline(unit, unit.bleedOn!)} o hasta que se mueva en ese turno.`;
}

function doomedHelp(unit: Unit): string {
  const doomedNow = game!.active === unit.owner && unit.printed!.doomed! <= game!.players[unit.owner].turns;
  return `Condenada: se destruye al final de ${doomedNow ? 'este turno' : 'su próximo turno propio'}, salvo destrucción anterior`;
}

function printedStatuses(unit: Unit): string {
  const weakNames = { base: 'Merma de Fuerza', move: 'Lastre del Umbral', mental: 'Velo Opresor', physical: 'Filo Embotado' } as const;
  const weakness = (Object.keys(weakNames) as (keyof typeof weakNames)[]).filter(key => unit.weakenUntil?.[key] !== undefined)
    .map(key => `<br>${weakNames[key]}: ${statusDeadline(unit, unit.weakenUntil![key]!)}`).join('');
  const printed = unit.printed;
  if (!printed) return weakness;
  const cleanup = (['anchor', 'overstimulate', 'bloodlust'] as const).filter(effect => printed[effect] !== undefined)
    .map(effect => `<br>${effectNames[effect]} activo: ${statusDeadline(unit, printed[effect]!)}${effect === 'bloodlust' ? ' o hasta el primer ataque ordinario' : ''}`);
  const protections = (['guard', 'scapegoat', 'knights-promise', 'spotlight'] as const).filter(effect => printed[effect] !== undefined)
    .map(effect => `<br>${effectNames[effect]} activo: hasta el inicio del próximo turno propio${effect === 'spotlight' ? '' : ' o hasta consumirse'}`);
  const promiseNow = printed['false-promise'] !== undefined && game!.active === unit.owner && printed['false-promise'] <= game!.players[unit.owner].turns;
  const promise = printed['false-promise'] !== undefined ? `<br>Falsa promesa activa: hasta el final de ${promiseNow ? 'este turno' : 'su próximo turno propio'} o hasta consumirse` : '';
  const flame = printed['purifying-flame'] ? `<br>Llama purificadora activa: ${printed['purifying-flame']} inicio(s) de turno propio restantes` : '';
  const doomed = printed.doomed !== undefined ? `<br>${doomedHelp(unit)}` : '';
  return weakness + cleanup.join('') + protections.join('') + promise + flame + doomed;
}

function cardToken(card: CardDefinition, owner?: Owner, unit?: Unit): string {
  if (card.kind !== 'creature') return pieceGlyph(card);
  const statuses = unit ? `${unit.stunUntil !== undefined ? effectIcon('vertigo', '', unitStatusHelp(unit, 'vertigo')) : ''}${unit.bleedOn !== undefined ? effectIcon('bleed', '', unitStatusHelp(unit, 'bleed')) : ''}${unit.resPenalty ? effectIcon('rend', '−' + unit.resPenalty) : ''}${unit.printed?.bloodlust !== undefined ? effectIcon('bloodlust') : ''}${unit.printed?.['purifying-flame'] ? effectIcon('purifying-flame', String(unit.printed['purifying-flame'])) : ''}${(['guard', 'scapegoat', 'knights-promise', 'spotlight', 'false-promise'] as const).filter(effect => unit.printed?.[effect] !== undefined).map(effect => effectIcon(effect)).join('')}${unit.printed?.doomed !== undefined ? `<span class="effect-icon" title="${escape(doomedHelp(unit))}" aria-label="Condenada">☠</span>` : ''}` : '';
  const marks = unit ? [unit.weakenUntil?.base !== undefined && 'Merma de Fuerza', unit.weakenUntil?.move !== undefined && 'Lastre del Umbral', unit.weakenUntil?.mental !== undefined && 'Velo Opresor', unit.weakenUntil?.physical !== undefined && 'Filo Embotado', unit.fractured && 'Marca de Fractura', unit.warded && 'Amparo Onírico', unit.mirrorAttack && 'Espejo del Agravio', unit.resBonus && 'Piel de Piedra'].filter(Boolean).map(name => `<span class="effect-icon" title="${name}" aria-label="${name}">✦</span>`).join('') : '';
  return `<span class="unit-token ${owner === undefined ? 'owner-neutral' : `owner-${owner}`} ">${owner === undefined ? '' : `<span class="unit-owner">${owner === 0 ? 'Sur' : 'Norte'}</span>`}${pieceGlyph(card)}<span class="unit-family">${glyph(card)}</span><span class="unit-values"><span title="Ataque impreso ${card.attack === 'mental' ? 'mental' : 'físico'}">${icon(card.attack === 'mental' ? 'brain' : 'sword')}<b>${card.atk}</b></span><span title="Resistencia restante">${icon('heart')}<b>${unit ? remainingRes(unit) : card.res}</b></span></span>${unit && equippedItems(unit).length ? `<span class="equipped-mark" title="${escape(equippedItems(unit).map(item => CARD_BY_ID[item.id].name).join(', '))}">◇</span>` : ''}${statuses || marks ? `<span class="unit-status">${statuses}${marks}</span>` : ''}</span>`;
}

function cardFace(card: CardDefinition, owner?: Owner): string {
  return `<span class="game-card-top"><span class="family-label">${glyph(card)}${names[card.family]}</span>${cost(card)}</span><span class="card-illustration">${cardToken(card, owner)}</span><h3>${escape(card.name)}</h3><span class="card-statline">${cardStats(card)}</span>`;
}

function cardOrigin(card: CardDefinition): string {
  const origin = CARD_ORIGIN[card.id];
  return origin ? `<p><b>Origen:</b> ${escape(origin)}</p>` : '';
}

function cardReference(card: CardDefinition, owner?: Owner): string {
  const lore = CARD_LORE[card.id];
  return `<div class="inspector-heading">${cardToken(card, owner)}<div><span class="family-label">${glyph(card)}${names[card.family]}</span><h3>${escape(card.name)}</h3></div></div>${cardOrigin(card)}${cost(card)}<div class="inspector-stats">${cardStats(card)}</div><p>${escape(card.attackEffect ? card.text.replace(', si corresponde.', ' (consulta las condiciones).') : card.text)}</p>${card.kind === 'creature' && (Object.hasOwn(CARDS, card.id) || card.attackEffect) ? cardEffects(card) : ''}${lore ? `<details class="card-effects"><summary>Lore</summary><p>${escape(lore)}</p></details>` : ''}`;
}

function header(inMatch = false): string {
  return `<header class="topbar"><a class="brand" href="#" data-home>${glyph()}<span>Mage <i>vs.</i> Mage<small>Out of your mind</small></span></a><div class="header-actions"><button class="btn btn-ghost btn-sm menu-toggle" data-menu data-focus-key="menu" aria-expanded="false" aria-controls="main-menu" aria-label="Menú"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 6h16M4 12h16M4 18h16"/></svg></button><nav id="main-menu" aria-label="Menú principal"><button class="btn btn-ghost btn-sm" data-deck>Colección completa</button>${inMatch ? '<button class="btn btn-ghost btn-sm" data-my-deck>Mazo inicial</button>' : ''}<button class="btn btn-ghost btn-sm" data-rules>Reglamento</button>${inMatch ? '<button class="btn btn-ghost btn-sm" data-restart data-focus-key="restart">Reiniciar</button>' : '<span class="local-note">Partida local · v0.1</span>'}</nav>${inMatch ? '<button class="btn btn-ghost btn-sm" data-exit>Salir</button>' : ''}</div></header>`;
}

function startScreen(): string {
  if (localSetup) return `${header()}<main class="handoff-screen"><h1>¿Quiénes juegan?</h1><p>Ambos nombres son obligatorios.</p><form class="player-setup" data-local-setup><label>Jugador del Sur · azul<input class="input" id="south-name" required maxlength="30" autocomplete="off"></label><label>Jugador del Norte · rojo<input class="input" id="north-name" required maxlength="30" autocomplete="off"></label><button class="btn btn-primary" type="submit">Comenzar duelo</button><button class="btn" type="button" data-setup-back>Volver</button></form></main>`;
  if (spectatorSetup) return `${header()}<main class="handoff-screen"><h1>Duelo de bots</h1><form class="player-setup" data-spectator-setup>${([0, 1] as const).map(owner => `<label>Bot del ${owner === 0 ? 'Sur' : 'Norte'}<select class="select" name="bot-${owner}">${BOT_DIFFICULTIES.map(level => `<option value="${escape(level.id)}" ${level.id === spectatorBots[owner] ? 'selected' : ''}>${escape(level.label)}</option>`).join('')}</select></label>`).join('')}<button class="btn btn-primary" type="submit">Observar duelo</button><button class="btn" type="button" data-setup-back>Volver</button></form></main>`;
  if (botSetup) return `${header()}<main class="handoff-screen"><h1>Elige la dificultad</h1><form class="player-setup" data-bot-setup><label for="bot-difficulty">Dificultad</label><select class="select" id="bot-difficulty" name="difficulty" aria-describedby="bot-description">${BOT_DIFFICULTIES.map(level => `<option value="${escape(level.id)}" ${level.id === botDifficulty ? 'selected' : ''}>${escape(level.label)}</option>`).join('')}</select><p id="bot-description">${escape(BOT_DIFFICULTIES.find(level => level.id === botDifficulty)!.description)}</p><button class="btn btn-primary" type="submit">Comenzar duelo</button><button class="btn" type="button" data-setup-back>Volver</button></form></main>`;
  return `${header()}<main class="welcome"><section class="welcome-copy">
    <p class="edition">Un duelo táctico cartesiano</p><h1>La batalla también<br>ocurre <em>dentro.</em></h1>
    <p class="welcome-description">Protege tu cuerpo. Conserva la cordura.<br>Conquista un tablero donde la fuerza y el pensamiento siguen reglas distintas.</p>
    <div class="start-actions"><button class="btn btn-primary" data-start="bot">Jugar contra el bot <span aria-hidden="true">◇</span></button><button class="btn" data-start="hotseat">Dos jugadores · misma pantalla</button><button class="btn" data-start="spectator">Observar bots</button><a class="btn" href="/lab.html">Laboratorio de bots</a></div>
    <p class="start-note">${escape(BOT_DIFFICULTIES[0].description)}<br>Sin cuentas, conexión a servicios ni guardado de partidas.</p>
    <div class="welcome-facts"><span><b>60</b> cartas por Mago</span><span><b>24</b> casillas de combate</span><span><b>2</b> formas de vencer</span></div></section>
    <section class="welcome-table" aria-label="Representación del tablero y las dos fuerzas"><div class="orbit orbit-one"></div><div class="orbit orbit-two"></div><div class="preview-board">${Array.from({ length: 24 }, (_, i) => `<div class="preview-cell ${(row(i) + i % 6) % 2 ? 'dark' : ''}">${i === 8 ? pieceGlyph(CARDS.C01) : i === 15 ? pieceGlyph(CARDS.M02) : i === 20 ? pieceGlyph(CARDS.H01) : ''}</div>`).join('')}</div><div class="force-label body-label"><span class="matter-dot">Materia</span><strong>Res extensa</strong></div><div class="force-label mind-label"><span class="focus-dot">Foco</span><strong>Res cogitans</strong></div><p class="table-caption">Agota la Vida <span>o</span> la Cordura del rival.</p></section></main>
    <footer class="welcome-footer">Dos mazos idénticos. Dos voluntades opuestas.<span>Reglas actuales en pantalla</span></footer>`;
}

function playerBar(owner: Owner): string {
  const player = game!.players[owner];
  const active = game!.active === owner && game!.phase !== 'finished';
  return `<section class="player-bar owner-${owner} ${active ? 'active-player' : ''}" aria-label="Estado de ${escape(player.name)}">
    <div class="player-identity"><span class="player-seal">${owner === 0 ? 'S' : 'N'}</span><div><h2>${escape(player.name)}</h2><span>${owner === 0 ? 'Sur · azul' : 'Norte · rojo'} · ${active ? 'Turno activo' : 'En espera'}${player.delirium ? ` · ${effectIcon('delirium', String(player.delirium))}` : ''}</span></div></div>
    <div class="vitals"><label>${icon('heart')} Vida <strong>${player.health}<small>/20</small></strong><progress class="health-meter" max="20" value="${player.health}" aria-label="Vida de ${escape(player.name)}"></progress></label><label>Cordura <strong>${player.sanity}<small>/20</small></strong><progress class="sanity-meter" max="20" value="${player.sanity}" aria-label="Cordura de ${escape(player.name)}"></progress></label></div>
    <div class="player-resources"><span class="matter-dot" title="Materia">${player.matter}<small>Materia</small></span><span class="focus-dot" title="Foco">${player.focus}<small>Foco</small></span></div><div class="zone-counts"><span>Mazo <b>${player.deck.length}</b> · Mano <b>${player.hand.length}</b></span><div class="flex flex-wrap justify-end gap-x-3"><button class="zone-link" data-zone="${owner}" data-zone-kind="grave">Cementerio ${player.grave.length}</button><button class="zone-link" data-zone="${owner}" data-zone-kind="exile">Exilio ${player.exile.length}</button></div></div></section>`;
}

function currentActions(): Action[] {
  if (!game || spectator || shownRoll || game.phase === 'finished' || (game.mode === 'bot' && decisionOwner(game) === 1)) return [];
  return legalActions(game);
}

function selectionActions(): Action[] {
  const actions = currentActions();
  if (game?.pending) return actions;
  if (selectedCard) return actions.filter(action => action.card === selectedCard && action.type === (game?.phase === 'discard' ? 'discard' : 'play') &&
    (castSource === undefined || action.source === castSource));
  if (selectedUnit) return actions.filter(action => action.unit === selectedUnit && (!attackType || action.attackType === attackType));
  return [];
}

function board(): string {
  const actions = selectionActions();
  const available = legalActions(game!);
  const card = game!.players[decisionOwner(game!)].hand.find(c => c.uid === selectedCard);
  const needsSource = card && CARD_BY_ID[card.id].kind === 'spell' && castSource === undefined;
  const needsType = false;
  let squares = '';
  const perspective = game!.mode === 'bot' ? 0 : viewer ?? game!.active;
  for (let visualRow = 0; visualRow < 4; visualRow++) {
    const r = perspective === 0 ? 3 - visualRow : visualRow;
    for (let visualCol = 0; visualCol < 6; visualCol++) {
      const col = perspective === 0 ? visualCol : 5 - visualCol;
      const cell = r * 6 + col;
      const unit = game!.units.find(piece => piece.cell === cell);
      const card = unit ? CARD_BY_ID[unit.card.id] : undefined;
      const valid = !needsType && actions.some(action => needsSource ? action.source === cell : action.cell === cell || (unit && (action.target === unit.card.uid || (action.type === 'opportunity' && action.unit === unit.card.uid))));
      const isSelected = Boolean(unit && unit.card.uid === selectedUnit) || castSource === cell;
      const zone = r === 0 ? 'Retaguardia Sur' : r === 3 ? 'Retaguardia Norte' : r === 1 ? 'Vanguardia Sur' : 'Vanguardia Norte';
      const statuses = unit ? [unit.stunUntil !== undefined ? `Vértigo: ${unitStatusHelp(unit, 'vertigo')}` : '', unit.bleedOn !== undefined ? `Hemorragia: ${unitStatusHelp(unit, 'bleed')}` : '', unit.resPenalty ? `Hendidura ${unit.resPenalty}: ${effectHelp.rend}` : '', unit.printed?.doomed !== undefined ? doomedHelp(unit) : ''].filter(Boolean) : [];
      const tracked = unit && unit.owner === game!.active && !game!.pending && ['move', 'combat'].includes(game!.phase);
      const ready = tracked && available.some(a => a.unit === unit.card.uid && a.type === (game!.phase === 'move' ? 'move' : 'attack'));
      const status = tracked ? ready ? game!.phase === 'move' ? 'Puede mover' : 'Puede atacar' : unit.stunUntil !== undefined ? 'Vértigo' : game!.phase === 'move' && unit.moved ? 'Ya movió' : game!.phase === 'combat' && unit.attacked ? 'Ya atacó' : 'No disponible' : '';
      const label = `${coordinate(cell)}, ${zone}${unit ? `, ${card!.name}, ${game!.players[unit.owner].name}, ${unitAttack(unit)}, RES restante ${remainingRes(unit)}${equippedItems(unit).length ? `, armamento: ${equippedItems(unit).map(item => CARD_BY_ID[item.id].name).join(', ')}` : ''}${statuses.length ? `, ${statuses.join(', ')}` : ''}${status ? `, ${status}` : ''}` : ', libre'}${valid ? ', objetivo disponible' : ''}`;
      squares += `<button class="board-cell ${(r + col) % 2 ? 'dark-cell' : ''} ${valid ? `legal-cell ${game!.phase === 'combat' ? 'attack-target' : 'move-target'}` : ''} ${isSelected ? 'selected-cell' : ''} ${tracked ? ready ? 'ready-unit' : 'spent-unit' : ''}" data-cell="${cell}" data-focus-key="cell-${cell}" aria-label="${escape(label)}" aria-pressed="${isSelected}">
        <span class="coordinate">${coordinate(cell)}</span>${status ? `<span class="unit-availability" title="${escape(status)}">${icon(!ready ? 'blocked' : game!.phase === 'move' ? 'move' : 'attack')}<span>${status}</span></span>` : ''}${unit ? `${cardToken(card!, unit.owner, unit)}<span class="unit-name">${escape(card!.name)}</span>` : valid ? '<span class="destination-mark" aria-hidden="true"></span>' : ''}</button>`;
    }
  }
  const edge = (owner: Owner, reference: string) => {
    const targets = !needsType ? actions.filter(a => a.type === 'attack' && a.target === `mage-${owner}`) : [];
    return `<div class="board-edge ${targets.length ? 'mage-target' : ''}"><span>Retaguardia ${owner === 0 ? 'Sur' : 'Norte'} · ${escape(game!.players[owner].name)}</span>${targets.length ? targets.map(a => `<div data-mage-target>${actionButton(a, `Atacar al Mago${targets.length > 1 ? ` · ${a.attackType === 'physical' ? 'Vida' : 'Cordura'}` : ''}`)}</div>`).join('') : `<span>${reference}</span>`}</div>`;
  };
  const boardSelection = card && actions.length && squares.includes('legal-cell') ? `<div class="board-selection"><p>${escape(CARD_BY_ID[card.id].name)} · ${needsSource ? 'Elige una casilla libre resaltada de tu Retaguardia como origen del hechizo.' : 'Selecciona una casilla o un objetivo resaltado en el tablero.'}</p><button class="btn btn-sm" data-cancel-selection>Cancelar selección</button></div>` : '';
  return `<div class="board-frame" data-perspective="${perspective}">${boardSelection}${edge(perspective === 0 ? 1 : 0, 'Campo rival')}<div class="tactical-board" role="group" tabindex="-1" data-focus-key="board" aria-label="Tablero táctico de cuatro filas por seis columnas">${squares}</div>${edge(perspective, 'Tu campo de referencia')}</div>`;
}

function hand(): string {
  const owner = visibleHand(game!, viewer, spectator);
  if (owner === undefined) return '<section class="hand-panel"><p>Mano oculta</p></section>';
  const player = game!.players[owner];
  const canAct = decisionOwner(game!) === owner && !game!.pending && ['deploy', 'discard'].includes(game!.phase);
  const available = currentActions();
  const cards = player.hand.map(instance => {
    const card = CARD_BY_ID[instance.id];
    const playable = canAct && available.some(action => action.card === instance.uid);
    const reason = playable ? game!.phase === 'discard' ? 'Disponible para descartar' : 'Disponible para jugar' : !canAct ? 'No se juega en esta etapa' : player.matter < card.matter || player.focus < card.focus ? 'Recursos insuficientes' : 'Sin origen u objetivo legal';
    return { playable, html: `<article class="card game-card ${card.family} ${selectedCard === instance.uid ? 'selected-card' : ''} ${playable ? 'playable-card' : 'unplayable-card'}"><button class="card-select" data-select-card="${escape(instance.uid)}" data-focus-key="card-${escape(instance.uid)}" aria-pressed="${selectedCard === instance.uid}" aria-label="${escape(card.name)}, ${escape(reason)}">${cardFace(card, owner)}</button><button class="btn btn-ghost btn-sm info-button" data-info-card="${card.id}" aria-label="Información y efectos de ${escape(card.name)}">i</button></article>` };
  });
  return `<section class="hand-panel" data-hand-owner="${owner}" tabindex="-1" data-focus-key="hand" aria-label="Mano de ${escape(player.name)}"><div class="section-heading"><h2>Mano de ${escape(player.name)}</h2><span>${player.hand.length} cartas · máximo 7 al cerrar el turno</span></div><div class="hand-strip">${[true, false].map(playable => {
    const group = cards.filter(card => card.playable === playable);
    return group.length ? `<div class="hand-group"><h3>${playable ? 'Disponibles' : 'No jugables ahora'} · ${group.length}</h3><div class="hand-cards">${group.map(card => card.html).join('')}</div></div>` : '';
  }).join('')}</div>${!cards.length ? '<p class="empty-hand">No quedan cartas en tu mano.</p>' : ''}</section>`;
}

function actionButton(action: Action, title: string, description = ''): string {
  const index = legalActions(game!).findIndex(candidate => JSON.stringify(candidate) === JSON.stringify(action));
  return `<button class="btn action-option" data-action="${index}" data-focus-key="action-${index}"><span>${escape(title)}${description ? `<small>${escape(description)}</small>` : ''}</span><span aria-hidden="true">›</span></button>`;
}

function describeAction(action: Action): string {
  if (action.type === 'opportunity') {
    const unit = unitById(game!, action.unit)!;
    return `${CARD_BY_ID[unit.card.id].name} · ${coordinate(unit.cell)}`;
  }
  if (action.type === 'play') {
    if (action.recast) {
      const spell = game!.players[game!.active].grave.find(card => card.uid === action.recast)!;
      return `${CARD_BY_ID[spell.id].name} (${spell.uid}) · ${describeAction({ ...action, card: spell.uid, recast: undefined })}`;
    }
    if (action.cell !== undefined) return `Invocar en ${coordinate(action.cell)}`;
    const player = game!.players[game!.active];
    const played = [...player.hand, ...player.grave].find(card => card.uid === action.card);
    const definition = played && CARD_BY_ID[played.id];
    if (definition?.spellEffect === 'swap-control') {
      const ally = unitById(game!, action.unit)!;
      const foe = unitById(game!, action.target)!;
      return `${CARD_BY_ID[ally.card.id].name} · ${coordinate(ally.cell)} ↔ ${CARD_BY_ID[foe.card.id].name} · ${coordinate(foe.cell)}`;
    }
    if (definition?.spellEffect === 'relay') {
      const outgoing = unitById(game!, action.target)!;
      const replacement = player.grave.find(c => c.uid === action.choice)!;
      return `${CARD_BY_ID[outgoing.card.id].name} · ${coordinate(outgoing.cell)} → ${CARD_BY_ID[replacement.id].name} (${replacement.uid})`;
    }
    if (action.choice) {
      const pact = definition?.pact;
      if (pact) {
        const gift = player.hand.find(card => card.uid === action.target)!;
        const labels = { health: 'Vida', sanity: 'Cordura', matter: 'Materia', focus: 'Foco' };
        const reward = pact.rewards[action.choice === '1' ? 1 : 0].map(([key, amount]) => `+${amount} ${labels[key]}`).join(' y ');
        return `Entregar ${CARD_BY_ID[gift.id].name} · ${reward}`;
      }
      const target = unitById(game!, action.target);
      const ally = unitById(game!, action.unit);
      const item = [...game!.players[game!.active].grave, ...game!.units.flatMap(equippedItems)].find(card => card.uid === action.choice);
      const outgoing = ally && equippedItems(ally).find(card => card.uid === action.item);
      if (item && target) return `${CARD_BY_ID[item.id].name} (${item.uid}) · ${CARD_BY_ID[target.card.id].name} ${coordinate(target.cell)}${ally ? ` → ${CARD_BY_ID[ally.card.id].name} ${coordinate(ally.cell)}` : ''}${outgoing ? ` ↔ ${CARD_BY_ID[outgoing.id].name} (${outgoing.uid})` : ''}`;
    }
    if (action.target) {
      const unit = unitById(game!, action.target);
      const recalled = game!.players[game!.active].grave.find(c => c.uid === action.target);
      const bounce = definition?.spellEffect === 'bounce-ally' || definition?.spellEffect === 'bounce-enemy';
      return `${unit ? bounce ? 'Devolver' : 'Elegir' : 'Recuperar'} ${unit ? CARD_BY_ID[unit.card.id].name : recalled ? CARD_BY_ID[recalled.id].name : 'objetivo'}`;
    }
    return `Lanzar desde ${coordinate(action.source!)}`;
  }
  if (action.type === 'discard') return 'Descartar esta carta';
  if (action.type === 'choose-chain') return CARD_BY_ID[action.choice as CardId].name;
  if (action.type === 'roll-chain') return 'Tirar para continuar';
  if (action.type === 'finish-chain') return 'Terminar la cadena';
  if (action.type === 'attack') {
    const target = unitById(game!, action.target);
    return `${target ? CARD_BY_ID[target.card.id].name : 'Mago'} · ${action.attackType === 'physical' ? 'Físico' : 'Mental'}`;
  }
  return 'Resolver acción';
}

function spectatorControls(): string {
  const previousDisabled = spectatorCursor === 0;
  const nextDisabled = !spectatorPaused || spectatorStep || (spectatorCursor === spectatorHistory.length - 1 && game?.phase === 'finished');
  const toggle = spectatorPaused ? 'Reanudar' : 'Pausar';
  return `<div class="spectator-controls"><label for="spectator-speed">Velocidad: <output data-spectator-speed-value for="spectator-speed">x${spectatorSpeeds[spectatorSpeed]}</output></label><input class="range range-primary spectator-speed" id="spectator-speed" data-spectator-speed type="range" min="0" max="5" step="1" value="${spectatorSpeed}" aria-valuetext="x${spectatorSpeeds[spectatorSpeed]}"><div class="spectator-buttons"><span title="Paso anterior"><button class="btn" data-spectator-previous aria-label="Paso anterior" title="Paso anterior" ${previousDisabled ? 'disabled' : ''}>⏮</button></span><span title="${toggle}"><button class="btn" data-spectator-pause aria-label="${toggle}" title="${toggle}">${spectatorPaused ? '▶' : '⏸'}</button></span><span title="Paso siguiente"><button class="btn" data-spectator-step aria-label="Paso siguiente" title="Paso siguiente" ${nextDisabled ? 'disabled' : ''}>⏭</button></span></div></div>`;
}

function commandPanel(): string {
  const state = game!;
  const owner = decisionOwner(state);
  const player = state.players[owner];
  const busy = (spectator || (state.mode === 'bot' && owner === 1)) && state.phase !== 'finished';
  const actions = currentActions();
  let content = '';
  if (state.phase === 'finished') {
    const result = matchSnapshot(state, stats!);
    content = `<div class="victory-panel">${glyph(undefined, true)}<p>El duelo ha terminado</p><h2>${escape(state.players[state.winner!].name)} gana</h2><div class="victory-stats"><section class="victory-stat-card"><h3>Partida</h3><dl><div><dt>Turnos</dt><dd>${result.turns}</dd></div><div><dt>Comenzó</dt><dd>${escape(result.players[result.first].name)}</dd></div></dl></section>${result.players.map(player => `<section class="victory-stat-card"><h3>${escape(player.name)}</h3><dl><div><dt>Vida</dt><dd>${player.health}</dd></div><div><dt>Cordura</dt><dd>${player.sanity}</dd></div><div><dt>Invocadas</dt><dd>${player.summoned}</dd></div><div><dt>Criaturas propias destruidas</dt><dd>${player.destroyed}</dd></div></dl></section>`).join('')}</div>${spectator ? spectatorControls() : ''}<button class="btn btn-primary" data-restart>Nueva partida</button><button class="btn btn-ghost mt-2" data-exit>Salir</button></div>`;
  } else if (busy) {
    content = spectator ? `<div class="bot-status"><h2 class="spectator-heading"><span data-spectator-title>${spectatorPaused ? 'Duelo en pausa' : 'Los bots están jugando'}</span><span aria-hidden="true">Duelo en pausa</span><span aria-hidden="true">Los bots están jugando</span></h2><p>Las manos y los mazos permanecen ocultos.</p>${spectatorControls()}</div>` : `<div class="bot-status"><span class="thinking-dot" aria-hidden="true"></span><h2>El bot está decidiendo</h2><p>${escape(BOT_DIFFICULTIES.find(level => level.id === botDifficulty)!.description)} No tiene acceso a la información privada de tu mano ni de tu mazo.</p></div>`;
  } else if (state.pending?.kind === 'insight') {
    const insight = privateInsight(state, viewer);
    if (insight) {
      const deck = insight.deck.map(card => CARD_BY_ID[card.id].name);
      const hand = insight.hand.map(card => CARD_BY_ID[card.id].name);
      content = `<h2>Visión privada</h2>${deck.length ? `<p>Próximas cartas de tu mazo: ${escape(deck.join(' · '))}.</p>` : ''}${hand.length ? `<p>Mano rival: ${escape(hand.join(' · '))}.</p>` : ''}${insight.reorder && deck.length > 1 ? '<p>Elige el orden, de la primera carta a la última.</p>' : ''}${actions.map(action => actionButton(action, action.choice ? Array.from(action.choice, index => deck[Number(index)]).join(' → ') : 'Cerrar visión')).join('')}`;
    }
  } else if (state.pending?.kind === 'opportunity') {
    content = `<h2>Golpe de oportunidad</h2><p>${escape(player.name)}, elige quién intenta detener el movimiento. Impacta con 3–6 y causa 1 de daño.</p>${actions.map(action => actionButton(action, describeAction(action))).join('')}`;
  } else if (state.pending?.kind === 'effect') {
    content = actions.length === 1 ? '<p>Aplicando el único efecto disponible…</p>' : `<h2>Elige el efecto</h2><p>El daño del ataque ya está aplicado.</p>${actions.map(action => actionButton(action, effectNames[action.effect!], effectHelp[action.effect!])).join('')}`;
  } else if (state.pending?.kind === 'recover') {
    const cards = state.pending.cards;
    content = `<h2>Piel de Ouroboros</h2><p>Elige una carta para devolverla a tu mano.</p>${actions.map(action => actionButton(action, CARD_BY_ID[cards.find(card => card.uid === action.card)!.id].name)).join('')}`;
  } else if (state.pending?.kind === 'chain') {
    content = `<h2>Cadena de ataques</h2><p>Elige cómo continuar o termina la cadena.</p>${actions.map(action => actionButton(action, describeAction(action))).join('')}`;
  } else if (state.pending?.kind === 'reincarnate') {
    const card = CARD_BY_ID[state.pending.card.id];
    content = `<h2>Reencarnación</h2>${glyph(card)}<h3>${escape(card.name)}</h3><p>Paga 1 de Materia y 1 de Foco para devolverla a las últimas tres posiciones de tu mazo.</p>${actions.map(action => actionButton(action, action.choice === 'yes' ? 'Pagar y reencarnar' : 'Enviar al cementerio')).join('')}`;
  } else if (state.phase === 'recharge') {
    const labels: Record<string, [string, string]> = { matter: ['+2 Materia', 'Energía física'], focus: ['+2 Foco', 'Energía mental'], both: ['+1 Materia y +1 Foco', 'Reserva equilibrada'] };
    content = `<h2>Recarga tu reserva</h2><p>Elige una opción. El límite de 5 por recurso se aplica al finalizar el turno.</p>${actions.map(action => actionButton(action, ...labels[action.choice!])).join('')}`;
  } else {
    const instance = player.hand.find(card => card.uid === selectedCard);
    const piece = unitById(state, selectedUnit);
    const card = instance ? CARD_BY_ID[instance.id] : piece ? CARD_BY_ID[piece.card.id] : undefined;
    if (card) {
      content = `<div class="inspector ${card.family}">${instance ? `<h3>${escape(card.name)}</h3>` : cardReference(card, piece?.owner)}${piece ? `<p class="unit-detail">${coordinate(piece.cell)} · ${escape(state.players[piece.owner].name)}<br>RES restante: ${remainingRes(piece)}<br>${unitAttack(piece)}${equippedItems(piece).length ? `<br>Armamento: ${escape(equippedItems(piece).map(item => CARD_BY_ID[item.id].name).join(', '))}` : ''}${piece.moved ? ' · Ya se movió' : ''}${piece.attacked ? ' · Ya atacó' : ''}${piece.stunUntil !== undefined ? `<br>Vértigo activo: ${statusDeadline(piece, piece.stunUntil)}` : ''}${piece.bleedOn !== undefined ? `<br>Hemorragia activa: ${statusDeadline(piece, piece.bleedOn)} o hasta que se mueva en ese turno` : ''}${piece.resPenalty ? `<br>Hendidura: −${piece.resPenalty} RES máxima` : ''}${printedStatuses(piece)}</p>` : ''}</div>`;
      let candidates = selectionActions();
      if (instance && card.kind === 'spell' && state.phase === 'deploy' && candidates.length && castSource === undefined) {
        content += '<p class="instruction">Elige una casilla libre resaltada de tu Retaguardia como origen del hechizo.</p>';
      } else {
        if (candidates.some(action => action.type === 'move' || action.type === 'attack')) content += '<p class="instruction">Selecciona una casilla o un objetivo resaltado en el tablero.</p>';
        if (candidates.some(action => action.type === 'attack' && action.target?.startsWith('mage-'))) content += '<p class="instruction">Ataca al Mago desde el borde resaltado del tablero.</p>';
        const listed = candidates.filter(action => ['play', 'discard'].includes(action.type));
        if (listed.length) content += `<div class="action-list">${listed.map(action => actionButton(action, describeAction(action))).join('')}</div>`;
        if (!candidates.length) content += '<p class="unavailable">No tiene acciones disponibles en esta etapa. Revisa recursos, objetivos, Vértigo o el turno de invocación.</p>';
      }
    } else {
      const hints = { scrap: 'Puedes desguazar una criatura de Cuerpo de tu cementerio.', deploy: 'Selecciona una carta de tu mano para invocarla, equiparla o lanzar un hechizo.', move: 'Selecciona una criatura propia para ver sus destinos legales.', combat: 'Selecciona una criatura propia para ver a quién puede atacar.', discard: player.hand.length > 7 ? `Elige ${player.hand.length - 7} carta(s) de tu mano para descartar.` : 'La limpieza está completa.', 'end-turn': 'Confirma para finalizar tu turno.', recharge: '', finished: '' };
      content = `<h2>${phaseNames[state.phase]}</h2><p>${hints[state.phase]}</p><div class="quiet-sigil">${glyph(undefined, true)}</div>`;
    }
    const scrap = actions.filter(action => action.type === 'scrap');
    if (scrap.length) content += `<section class="card scrap-options" aria-label="Desguazar"><h3>Desguazar · +1 Materia</h3><p>Una vez por turno: exilia una criatura de Cuerpo de tu cementerio y gana 1 de Materia. La carta sale de la partida.</p>${scrap.map(action => actionButton(action, `Desguazar ${CARD_BY_ID[player.grave.find(c => c.uid === action.card)!.id].name}`)).join('')}</section>`;
    const end = actions.find(action => action.type === 'end');
    if (end && state.phase !== 'discard') content += `<div class="phase-end">${actionButton(end, state.phase === 'scrap' ? 'Ir a Despliegue' : state.phase === 'deploy' ? 'Ir a Maniobra' : state.phase === 'move' ? 'Ir a Combate' : state.phase === 'combat' ? 'Ir a Limpieza' : 'Finalizar turno', 'Esta etapa se cierra; no podrás volver a ella.')}</div>`;
  }
  const selected = player.hand.find(c => c.uid === selectedCard);
  const choosingSpell = !!selected && (selected.id === 'M04' || !!CARD_BY_ID[selected.id].recallKind || !!CARD_BY_ID[selected.id].pact) && castSource !== undefined;
  const choosingType = attackTarget !== undefined;
  if (choosingType) content = `<h2>Tipo de ataque</h2><p>Elige cómo atacar al objetivo.</p>${actions.filter(action => action.type === 'attack' && action.unit === selectedUnit && action.target === attackTarget).map(action => actionButton(action, action.attackType === 'physical' ? 'Físico' : 'Mental')).join('')}`;
  if (!shownRoll && !busy && ((state.pending && !(state.pending.kind === 'effect' && actions.length === 1)) || choosingSpell || choosingType || state.phase === 'finished')) {
    foreground = content + (choosingSpell || choosingType ? '<button class="btn" data-cancel-selection>Cancelar selección</button>' : '');
    content = '<p>Resuelve la elección en primer plano para continuar.</p>';
  }
  const roll = state.lastRoll;
  const notices = `${message ? `<p class="error-message" role="alert">${escape(message)}</p>` : ''}${fallbackNotice ? `<p class="error-message" role="status">${escape(fallbackNotice)}</p>` : ''}`;
  return `<aside class="sidebar ${state.phase === 'recharge' && !state.pending ? 'recharge-active' : ''}"><section class="command-panel" aria-label="Acciones disponibles" tabindex="-1">${spectator && busy ? `<div data-spectator-notices>${notices}</div>` : notices}${content}</section><section class="dice-panel" aria-label="Última tirada"><div><span>Última tirada</span><p>${escape(roll?.label ?? 'Sin tiradas')}</p></div><div class="dice">${roll ? dice(roll, true) : '—'}</div></section><section class="chronicle"><div class="section-heading"><h2>Crónica del duelo</h2><span>Pública</span></div><ol aria-live="polite" aria-relevant="additions">${state.log.slice(-35).reverse().map(entry => `<li>${entry.die ? `<span class="log-die">${entry.die}</span>` : ''}${escape(entry.text)}</li>`).join('')}</ol></section></aside>`;
}

function dice(roll: Roll, revealed: boolean): string {
  return roll.values.map((value, index) => {
    const owner = roll.owners?.[index] ?? game!.active;
    const name = `${game!.players[owner].name} · ${owner === 0 ? 'Sur' : 'Norte'}`;
    return `<div class="die-group owner-${owner}"><span class="die-owner">${escape(name)}</span><span class="die-face ${revealed ? '' : 'rolling'}" aria-label="${escape(name)}: ${revealed ? value : 'tirando'}">${dieFace(revealed ? value : 5)}</span></div>`;
  }).join('');
}

function dieFace(value: number): string {
  const corners = [[16, 16], [48, 48], [48, 16], [16, 48]];
  const points = value === 1 ? [[32, 32]] : value === 2 ? corners.slice(0, 2) : value === 3 ? [...corners.slice(0, 2), [32, 32]] : value === 4 ? corners : value === 5 ? [...corners, [32, 32]] : [...corners, [16, 32], [48, 32]];
  return `<svg viewBox="0 0 64 64" aria-hidden="true">${points.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="5" fill="currentColor"/>`).join('')}</svg>`;
}

function rollScreen(): string {
  const values = shownRoll!.values;
  const paired = values.length === 2;
  const explanation = paired ? values[0] === values[1] ? 'Empate: ambos vuelven a tirar.' : `${game!.players[values[0] > values[1] ? 0 : 1].name} ${initiativePresentation ? 'comienza' : 'gana el desempate'}: ${Math.max(...values)} supera a ${Math.min(...values)}.` : 'El resultado se registra en la crónica y en Última tirada.';
  return `<section class="roll-screen" aria-label="Presentación de dados"><h2>${escape(shownRoll!.label)}</h2><p>${rollRevealed ? 'Resultado' : 'Tirando los dados'}</p><div class="dice">${dice(shownRoll!, rollRevealed)}</div><p class="roll-explanation" role="status">${rollRevealed ? escape(explanation) : 'Cada dado pertenece al jugador indicado. Las acciones esperan hasta confirmar el resultado.'}</p>${rollRevealed ? `<button class="btn btn-primary" data-roll-next>${initiativePresentation && !rollQueue.length ? 'Comenzar turno' : 'OK · Continuar'}</button>` : ''}</section>`;
}

function turnPanel(): string {
  const state = game!;
  const owner = decisionOwner(state);
  const hints = { recharge: 'Elige cómo recargar tu reserva.', scrap: 'Puedes desguazar una criatura de Cuerpo del cementerio.', deploy: 'Elige una carta disponible y después su casilla u objetivo.', move: 'Las criaturas marcadas «Puede mover» tienen destinos legales. Selecciona una y luego su destino.', combat: 'Las criaturas marcadas «Puede atacar» tienen objetivos. Selecciona una para atacar.', discard: 'Descarta hasta quedar con siete; la limpieza avanza sola.', 'end-turn': 'Finaliza el turno cuando quieras.', finished: 'El duelo terminó. Puedes iniciar otra partida.' };
  const next = state.pending ? state.pending.kind === 'opportunity' ? 'Elige quién realiza el golpe de oportunidad.' : state.pending.kind === 'effect' ? 'Elige el efecto del ataque.' : state.pending.kind === 'recover' ? 'Elige una carta para recuperar.' : state.pending.kind === 'insight' ? 'Resuelve la visión privada para continuar.' : state.pending.kind === 'chain' ? 'Decide si continúas la cadena.' : 'Decide si pagas la Reencarnación.' : hints[state.phase];
  const busy = (spectator || (state.mode === 'bot' && owner === 1)) && state.phase !== 'finished';
  const phases = ['recharge', 'scrap', 'deploy', 'move', 'combat', 'discard', 'end-turn'] as const;
  return `<aside class="turn-panel owner-${owner}" aria-label="Turno y siguiente acción"><p class="mobile-phase-instruction">${escape(busy ? `${spectator ? '' : 'Espera al bot. '}${botBusyInstruction(spectator)}` : next)}</p><details class="turn-details" ${typeof matchMedia === 'function' && matchMedia('(min-width: 801px)').matches ? 'open' : ''}><summary><span>Turno ${state.turn} · ${escape(state.players[state.active].name)} · ${state.pending ? 'Reacción de' : 'Decide'} ${escape(state.players[owner].name)}</span> <strong class="current-phase">${phaseNames[state.phase]}</strong></summary><span class="badge badge-outline">${spectator ? 'Observando bots' : state.mode === 'bot' ? `Contra bot · ${escape(BOT_DIFFICULTIES.find(level => level.id === botDifficulty)!.label)}` : 'Dos jugadores'}</span><h2>Turno ${state.turn}</h2><p>Turno de <strong>${escape(state.players[state.active].name)}</strong></p><p>${state.pending ? 'Reacción de' : 'Decide'} <strong>${escape(state.players[owner].name)}</strong></p><h3>Fases</h3><ol class="phase-track" aria-label="Fases">${phases.map((phase, index) => `<li class="${state.phase === 'finished' || index < phases.indexOf(state.phase as typeof phases[number]) ? 'completed-phase' : ''}" ${state.phase === phase ? 'aria-current="step"' : ''}>${index + 1}. ${phaseNames[phase]}</li>`).join('')}</ol><section class="next-action" aria-label="Qué hacer ahora"><h3>${busy ? 'Espera al bot' : 'Qué hacer ahora'}</h3><p>${busy ? botBusyInstruction(spectator) : next}</p>${state.phase === 'combat' && !busy && !state.pending ? '<p>Revisa el tablero antes de ir a Limpieza.</p>' : ''}</section><p class="owner-legend">Sur: azul · Norte: rojo<br>Cada familia conserva su símbolo.</p></details></aside>`;
}

function handoffScreen(): string {
  return `${header(true)}<main class="handoff-screen"><div class="handoff-symbol">${glyph(undefined, true)}</div><p>La información privada está oculta</p><h1>Pasa el control a<br><em>${escape(game!.players[decisionOwner(game!)].name)}</em></h1><p>${game!.pending ? 'Debe resolver una reacción. Después se devolverá el control.' : 'Su mano se mostrará solo después de confirmar.'}</p><button class="btn btn-primary" data-ready>Estoy listo · mostrar mi mano</button><small>No hay guardado: recargar pierde la partida.</small></main>`;
}

function render(): void {
  const liveGame = game;
  const liveEffect = effectNotice, liveMessage = message, liveFallback = fallbackNotice;
  const frame = spectator ? spectatorHistory[spectatorCursor] : undefined;
  if (frame) { game = frame.game; effectNotice = frame.effect; message = frame.message; fallbackNotice = frame.fallback; }
  try { renderView(); } finally { game = liveGame; effectNotice = liveEffect; message = liveMessage; fallbackNotice = liveFallback; }
}

const referenceTriggers = ['deck', 'my-deck', 'rules'] as const;
function focusKey(element: HTMLElement | null): string | undefined {
  const reference = referenceTriggers.find(name => element?.hasAttribute(`data-${name}`));
  return reference ? `reference:${reference}` : element?.dataset.focusKey;
}
function focusTarget(key: string): HTMLElement | null {
  const reference = referenceTriggers.find(name => key === `reference:${name}`);
  return app.querySelector<HTMLElement>(reference ? `[data-${reference}]` : `[data-focus-key="${CSS.escape(key)}"]`);
}

function renderView(): void {
  const handoff = !!game && !shownRoll && game.mode === 'hotseat' && viewer === undefined && game.phase !== 'finished';
  const menuOpen = !handoff && !!game && app.querySelector('[data-menu][aria-expanded="true"]') !== null;
  const focused = focusKey(document.activeElement as HTMLElement | null);
  if (handoff) returnFocusKey = undefined;
  else if (focused) returnFocusKey = focused;
  foreground = '';
  const scroll = app.querySelector('.hand-strip')?.scrollLeft ?? 0;
  if (!game) app.innerHTML = startScreen();
  else if (!shownRoll && game.mode === 'hotseat' && viewer === undefined && game.phase !== 'finished') app.innerHTML = handoffScreen();
  else {
    const perspective = game.mode === 'bot' ? 0 : viewer ?? game.active;
    const effect = effectNotice ? `<p class="effect-notice" role="status">${escape(effectNotice)}</p>` : '';
    const recharge = !spectator && !(game.mode === 'bot' && decisionOwner(game) === 1) && game.phase === 'recharge' && !game.pending;
    const chooseCard = !spectator && game.phase === 'deploy' && !game.pending && !selectedCard && !selectedUnit && visibleHand(game, viewer, spectator) !== undefined && currentActions().some(action => action.type === 'play' && game!.players[decisionOwner(game!)].hand.some(card => card.uid === action.card));
    const html = `${header(true)}<main class="match"><nav class="mobile-toolbar" aria-label="Navegación del duelo"><strong class="mobile-toolbar-phase">${phaseNames[game.phase]}</strong><button class="btn btn-sm mobile-actions" type="button" data-mobile-actions="${recharge ? 'recharge' : chooseCard ? 'hand' : ''}">${spectator ? 'Controles de reproducción' : recharge ? 'Elegir recarga' : chooseCard ? 'Elegir carta' : 'Acciones'}</button>${visibleHand(game, viewer, spectator) !== undefined ? '<button class="btn btn-sm" type="button" data-mobile-focus="board">Tablero</button><button class="btn btn-sm" type="button" data-mobile-focus="hand">Mano</button>' : ''}</nav><div class="match-layout">${turnPanel()}<div class="table-area">${playerBar(perspective === 0 ? 1 : 0)}${board()}${playerBar(perspective)}${hand()}</div>${commandPanel()}</div></main>${spectator && game.phase !== 'finished' ? `<div data-spectator-effect>${effect}</div>` : effect}`;
    if (spectator && game.phase !== 'finished' && app.querySelector('[data-spectator-speed]')) {
      const next = document.createElement('template');
      next.innerHTML = html;
      if (!updateSpectatorView(app, next.content)) app.innerHTML = html;
      else app.querySelector('.mobile-toolbar-phase')!.textContent = phaseNames[game.phase];
    } else app.innerHTML = html;
  }
  if (menuOpen) app.querySelector('[data-menu]')?.setAttribute('aria-expanded', 'true');
  if (shownRoll || foreground || phaseNotice) {
    document.querySelector('#reference-dialog')?.remove();
    app.insertAdjacentHTML('beforeend', `<dialog id="decision-dialog" class="modal" aria-label="${shownRoll ? 'Tirada de dados' : phaseNotice ? 'Avance de fase' : 'Decisión del duelo'}"><div class="modal-box decision-sheet" tabindex="-1">${shownRoll ? rollScreen() : phaseNotice ? game?.phase === 'discard' ? '<p role="status">Limpieza completa.</p>' : '<p role="status">No tiene acciones disponibles. Avanzando a la siguiente fase…</p>' : foreground}</div></dialog>`);
    const sheet = app.querySelector<HTMLDialogElement>('#decision-dialog')!;
    sheet.addEventListener('cancel', event => event.preventDefault());
    sheet.showModal();
    (sheet.querySelector<HTMLElement>('[data-roll-next], [data-action], [data-attack-type]') ?? sheet.querySelector<HTMLElement>('.modal-box'))?.focus();
  }
  const handStrip = app.querySelector('.hand-strip');
  if (handStrip) handStrip.scrollLeft = scroll;
  if (!game && localSetup) app.querySelector<HTMLInputElement>('#south-name')?.focus();
  if (shownRoll || foreground || phaseNotice || document.querySelector('dialog[open]')) return;
  else if (viewer === undefined && game?.mode === 'hotseat') app.querySelector<HTMLButtonElement>('[data-ready]')?.focus();
  else if (!spectator && returnFocusKey) {
    const target = focusTarget(returnFocusKey);
    if (target?.getClientRects().length && !target.closest('[inert]')) target.focus({ preventScroll: true });
  }
}

function resetSelection(): void {
  selectedCard = undefined; selectedUnit = undefined; castSource = undefined; attackType = undefined; attackTarget = undefined;
}

function start(mode: Game['mode']): void {
  const playerNames: [string, string] = spectator ? spectatorBots.map((id, owner) => `Bot ${owner === 0 ? 'Sur' : 'Norte'} · ${BOT_DIFFICULTIES.find(level => level.id === id)!.label}`) as [string, string] : game ? [game.players[0].name, game.players[1].name] : [app.querySelector<HTMLInputElement>('#south-name')?.value ?? '', mode === 'bot' ? `Bot · ${BOT_DIFFICULTIES.find(level => level.id === botDifficulty)!.label}` : app.querySelector<HTMLInputElement>('#north-name')?.value ?? ''];
  cancelTimers();
  returnFocusKey = undefined;
  app.querySelector('[data-menu]')?.setAttribute('aria-expanded', 'false');
  document.querySelector('#reference-dialog')?.remove();
  game = createLiveGame(mode, Math.random, playerNames, undefined, true);
  initialDeck = [...game.players[0].hand, ...game.players[0].deck].map(card => card.id).sort();
  stats = createMatchStats(game);
  spectatorPaused = false; spectatorStep = false;
  viewer = mode === 'bot' ? 0 : undefined;
  message = ''; fallbackNotice = ''; resetSelection();
  spectatorHistory = spectator ? [{ game, effect: '', message: '', fallback: '' }] : [];
  spectatorCursor = 0;
  if (spectator) { render(); scheduleBot(); return; }
  initiativePresentation = true; rollQueue = [...(game.rolls ?? [])];
  advanceRoll();
}

function cancelTimers(): void {
  clearTimeout(botTimer); clearTimeout(rollTimer);
  cancelBotWorker();
  clearInterval(rollAnimation);
  shownRoll = undefined; rollQueue = []; phaseNotice = false; effectNotice = '';
}

function cancelBotWorker(): void {
  clearTimeout(workerTimer);
  botWorker?.terminate();
  botWorker = undefined;
}

function scheduleVeryHard(expectedGame: Game): void {
  let worker: Worker;
  try {
    worker = new Worker(new URL('./game/bots/very-hard.worker.ts', import.meta.url), { type: 'module' });
    botWorker = worker;
  } catch {
    const action = chooseBotAction(expectedGame, 'hard', Math.random);
    if (action && game === expectedGame) {
      perform(action);
      ({ message, fallbackNotice } = fallbackMessages(spectator));
      if (spectator) spectatorHistory[spectatorCursor].fallback = fallbackNotice;
      render();
    }
    return;
  }
  const finish = (response?: unknown) => {
    if (botWorker !== worker || game !== expectedGame) return;
    cancelBotWorker();
    const candidate = response && typeof response === 'object' && 'action' in response ? response.action : undefined;
    const action = candidate && typeof candidate === 'object'
      ? legalActions(expectedGame).find(legal => Object.entries(legal).every(([key, value]) =>
        JSON.stringify(value) === JSON.stringify((candidate as Record<string, unknown>)[key])))
      : undefined;
    if (action) { perform(action); return; }
    const fallback = chooseBotAction(expectedGame, 'hard', Math.random);
    if (fallback) {
      perform(fallback);
      ({ message, fallbackNotice } = fallbackMessages(spectator));
      if (spectator) spectatorHistory[spectatorCursor].fallback = fallbackNotice;
      render();
    }
  };
  worker.onmessage = event => finish(event.data);
  worker.onerror = () => finish();
  worker.onmessageerror = () => finish();
  workerTimer = setTimeout(() => finish(), 10000);
  try { worker.postMessage(mediumObservation(expectedGame)); } catch { finish(); }
}

function advanceRoll(): void {
  clearTimeout(rollTimer);
  clearInterval(rollAnimation);
  shownRoll = rollQueue.shift(); rollRevealed = false;
  if (!shownRoll) { initiativePresentation = false; render(); scheduleBot(); return; }
  const expectedGame = game;
  const expectedRoll = shownRoll;
  render();
  if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    let frame = 0;
    rollAnimation = setInterval(() => {
      if (game !== expectedGame || shownRoll !== expectedRoll) return;
      app.querySelectorAll('.rolling').forEach((face, index) => { face.innerHTML = dieFace((frame + index) % 6 + 1); });
      frame++;
    }, 100);
  }
  rollTimer = setTimeout(() => {
    if (game !== expectedGame || shownRoll !== expectedRoll) return;
    clearInterval(rollAnimation);
    rollRevealed = true; render();
  }, 2000);
}

function perform(action: Action): void {
  if (!game || shownRoll) return;
  clearTimeout(botTimer);
  cancelBotWorker();
  phaseNotice = false;
  try {
    const previousRolls = game.rolls?.length ?? 0;
    const previousLog = game.log.length;
    const cleanup = !game.pending && game.phase === 'discard' && action.type === 'end';
    game = commitTransition(game, action, stats!);
    if (spectator && !cleanup) spectatorStep = false;
    const prevented = game.log.slice(previousLog).some(entry => entry.effectPrevented);
    effectNotice = action.type === 'effect' && action.effect ? prevented ? 'Manta de Nemea previene el estado.' : `Efecto aplicado: ${effectNames[action.effect]}. ${effectHelp[action.effect]}` : '';
    if (!spectator && game.pending?.kind === 'opportunity') {
      const forced = automaticAction(game);
      if (forced) game = commitTransition(game, forced, stats!);
    }
    viewer = nextViewer(game, viewer);
    if (viewer === undefined) {
      returnFocusKey = undefined;
      app.querySelector('[data-menu]')?.setAttribute('aria-expanded', 'false');
      document.querySelector('#reference-dialog')?.remove();
    }
    message = ''; resetSelection();
    if (spectator) {
      const frame = { game, effect: effectNotice, message, fallback: fallbackNotice };
      if (cleanup) spectatorHistory[spectatorCursor] = frame;
      else { spectatorHistory.push(frame); spectatorCursor = spectatorHistory.length - 1; }
    }
    rollQueue = game.rolls?.slice(previousRolls) ?? [];
    if (rollQueue.length && !spectator) { initiativePresentation = false; advanceRoll(); return; }
  } catch (error) {
    message = error instanceof Error ? error.message : 'No se pudo resolver la acción.';
  }
  render(); scheduleBot();
}

function scheduleBot(): void {
  clearTimeout(botTimer);
  if (!game || shownRoll) return;
  if (!mayAdvance(spectator, spectatorPaused, spectatorStep)) return;
  if (spectator && spectatorCursor < spectatorHistory.length - 1) {
    const expectedGame = game;
    botTimer = setTimeout(() => {
      if (game !== expectedGame || !mayAdvance(spectator, spectatorPaused, spectatorStep)) return;
      spectatorCursor++;
      spectatorStep = false;
      render(); scheduleBot();
    }, 500 / spectatorSpeeds[spectatorSpeed]);
    return;
  }
  if (game.phase === 'finished' || (game.mode === 'hotseat' && viewer === undefined)) return;
  if (!spectator && !game.pending && game.phase === 'discard' && game.players[game.active].hand.length <= 7) {
    phaseNotice = true;
    const expectedGame = game;
    render();
    botTimer = setTimeout(() => {
      if (game !== expectedGame || shownRoll) return;
      phaseNotice = false; perform({ type: 'end' });
    }, 1400);
    return;
  }
  const choices = game.pending?.kind === 'effect' ? legalActions(game) : [];
  const automatic = choices.length === 1 ? choices[0] : automaticAction(game);
  const difficulty = botForDecision(game, spectator ? spectatorBots : [botDifficulty, botDifficulty], spectator);
  if (!automatic && !difficulty) return;
  phaseNotice = !spectator && automatic?.type === 'end';
  if (phaseNotice) render();
  const expectedGame = game;
  botTimer = setTimeout(() => {
    if (game !== expectedGame || !mayAdvance(spectator, spectatorPaused, spectatorStep)) return;
    if (shownRoll) return;
    if (!automatic && difficulty === 'very-hard') { scheduleVeryHard(game); return; }
    const action = automatic ?? chooseBotAction(game, difficulty!, Math.random);
    if (action) perform(action);
  }, spectator ? 500 / spectatorSpeeds[spectatorSpeed] : phaseNotice ? 1400 : window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 100 : 500);
}

function exitMatch(): void {
  cancelTimers(); returnFocusKey = undefined; document.querySelector('#reference-dialog')?.remove(); game = undefined; spectatorHistory = []; spectatorCursor = 0; initialDeck = []; stats = undefined; viewer = undefined; spectator = false; localSetup = false; botSetup = false; resetSelection(); render();
  app.querySelector<HTMLElement>('[data-start="bot"]')?.focus();
}

function confirmExit(): void {
  const sheet = document.createElement('dialog');
  sheet.className = 'modal';
  sheet.setAttribute('aria-labelledby', 'exit-title');
  sheet.setAttribute('aria-describedby', 'exit-warning');
  sheet.innerHTML = `<div class="modal-box decision-sheet exit-sheet">
    <h2 id="exit-title">¿Abandonar la partida?</h2>
    <p id="exit-warning">Si vuelves al inicio, la partida actual no se guardará.</p>
    <form method="dialog" class="modal-action flex-wrap">
      <button class="btn" value="stay" autofocus>Seguir jugando</button>
      <button class="btn btn-error" value="leave">Abandonar partida</button>
    </form>
  </div>`;
  sheet.addEventListener('close', () => {
    sheet.remove();
    if (sheet.returnValue === 'leave') exitMatch();
    else scheduleBot();
  }, { once: true });
  document.body.append(sheet);
  sheet.showModal();
  clearTimeout(botTimer);
  cancelBotWorker();
}

function confirmRestart(): void {
  const sheet = document.createElement('dialog');
  sheet.className = 'modal';
  sheet.setAttribute('aria-labelledby', 'restart-title');
  sheet.setAttribute('aria-describedby', 'restart-warning');
  sheet.innerHTML = `<div class="modal-box decision-sheet">
    <h2 id="restart-title">¿Reiniciar la partida?</h2>
    <p id="restart-warning">Se perderá el duelo actual.</p>
    <form method="dialog" class="modal-action flex-wrap">
      <button class="btn" value="cancel" autofocus>Cancelar</button>
      <button class="btn btn-error" value="restart">Reiniciar partida</button>
    </form>
  </div>`;
  sheet.addEventListener('close', () => {
    sheet.remove();
    if (sheet.returnValue === 'restart' && game) start(game.mode);
    else scheduleBot();
  }, { once: true });
  document.body.append(sheet);
  sheet.showModal();
  clearTimeout(botTimer);
  cancelBotWorker();
}

function dialog(title: string, contents: string, insetReference = false): void {
  document.querySelector('#reference-dialog')?.remove();
  const sheet = document.createElement('dialog');
  sheet.id = 'reference-dialog'; sheet.className = insetReference ? 'modal inset-reference' : 'modal';
  sheet.setAttribute('aria-labelledby', 'reference-title');
  sheet.innerHTML = `<div class="modal-box reference-sheet"><div class="reference-header"><form method="dialog"><button class="btn btn-sm btn-ghost close-dialog" aria-label="Cerrar">${insetReference ? '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 5l14 14M19 5L5 19"/></svg>' : 'Cerrar'}</button></form><h2 id="reference-title">${escape(title)}</h2></div>${contents}</div><form method="dialog" class="modal-backdrop"><button aria-label="Cerrar ventana">Cerrar</button></form>`;
  const trigger = document.activeElement as HTMLElement | null;
  const triggerKey = focusKey(trigger);
  sheet.addEventListener('close', () => {
    sheet.remove();
    if (document.querySelector('dialog[open]')) return;
    const target = trigger?.isConnected ? trigger : triggerKey ? focusTarget(triggerKey) : null;
    if (target?.getClientRects().length && !target.closest('[inert]')) target.focus({ preventScroll: true });
  }, { once: true });
  document.body.append(sheet); sheet.showModal();
}

function showRules(): void {
  dialog('Reglas del duelo', `<h3>Cómo ganar</h3><p>Jugás como un Mago: usá tus cartas y criaturas para bajar la Vida o la Cordura del Mago rival a 0 y ganar. Cada Mago empieza con 20 de Vida y 20 de Cordura: son sus dos barras, y alcanza con que una llegue a 0 para perder.</p>
    <h3>Lo básico</h3><p>ATK es el ataque de una criatura: se usa para calcular su daño. RES es su Resistencia: cuánto daño puede soportar antes de ser destruida. Si llega a 0 de RES, queda destruida; no necesita llegar a un número negativo. Algunas cartas pueden evitarlo.</p><p>Materia y Foco son recursos que usás para pagar el costo de las cartas.</p><p>El tablero tiene cuatro filas. Cada jugador tiene una Vanguardia, la fila hacia el centro, y una Retaguardia, la fila detrás de ella. Una casilla adyacente está arriba, abajo o a un lado, no en diagonal.</p>
    <h3>Daño y curación</h3><p>Los eventos separados se resuelven en orden: no se suma una curación posterior para cancelar daño que ya se aplicó.</p><p>Por ejemplo, si un Mago tiene 1 de Vida o Cordura y recibe 2 de daño aplicado a esa misma barra sin prevención, llega a 0 y el duelo termina. Una curación posterior de 2 no lo revive.</p><p>Si una criatura tiene 1 de RES restante y recibe 2 de daño aplicado sin prevención ni rescate, queda destruida. Una curación posterior de 2 no la revive. Algunas cartas, como Corona o Falsa promesa, pueden evitar la destrucción.</p>
    <h3>Preparación</h3><p>Ambos usan la misma composición de 60 cartas, barajada por separado, y comienzan con 5 cartas y sin recursos.</p><p>La iniciativa compara un dado de cada jugador; en empate ambos vuelven a tirar. Quien juega segundo recibe automáticamente +1 de Materia o Foco según las criaturas que pueda pagar con una recarga normal; un empate exacto se sortea.</p>
    <h3>Inicio de turno</h3><p>Antes de la primera etapa ocurren estos pasos automáticos; no son una fase numerada aparte:</p><ol><li>Se preparan las criaturas propias y terminan las protecciones que vencen al inicio. Se aplican sus curaciones de inicio, incluida Llama purificadora.</li><li>Delirio hace perder 2 de Cordura; si termina el duelo, no se roba.</li><li>Roba una carta. Con el mazo vacío perdés 1 de Cordura en vez de robar.</li></ol><p>Después, la primera etapa es Recarga. El primer jugador recibe su sexta carta antes de Recarga.</p>
    <h3>Un turno, siete etapas</h3><ol><li>Recarga: +2 Materia, +2 Foco o +1 de cada uno.</li><li>Desguazar: una vez por turno puedes exiliar una criatura de Cuerpo de tu cementerio para ganar 1 Materia.</li><li>Despliegue: paga los costos para invocar en tu Vanguardia, equipar criaturas propias o lanzar hechizos inmediatos desde una Retaguardia libre. Algunas cartas indican excepciones.</li><li>Maniobra: mueve cada criatura habilitada una vez. Las recién invocadas esperan hasta su próximo turno salvo Carga.</li><li>Combate: cada criatura habilitada puede atacar una vez.</li><li>Limpieza: los recursos bajan a un máximo de 5 cada uno y vencen los estados correspondientes; elige qué cartas descartar hasta tener como máximo 7; luego se avanza automáticamente.</li><li>Fin de turno: confirma con el botón (el bot continúa automáticamente). Se destruyen las criaturas condenadas cuyo plazo venció y se resuelven sus reacciones; después se aplica Corazón de Tarasca y vence Falsa promesa cuando corresponda. Se comprueba la victoria si hubo criaturas condenadas; si el duelo continúa, comienza el turno rival.</li></ol>
    <p>Las etapas opcionales sin acciones legales avanzan automáticamente. Las elecciones obligatorias y las tiradas nunca se saltan.</p>
    <h3>Movimiento</h3><p>El movimiento normal usa pasos hacia arriba, abajo o a los lados; puede doblar y atravesar aliados, pero termina en una casilla libre.</p>
    <h3>¿Qué es una oportunidad?</h3><p>Una Oportunidad es una reacción extra antes de un movimiento normal que empieza en Vanguardia, si hay una criatura enemiga habilitada en una casilla adyacente a la casilla inicial. Habilitada significa que ya puede actuar y no está afectada por Vértigo.</p><p>Por ejemplo, si tu criatura se mueve a una casilla libre al lado en la misma Vanguardia y hay una enemiga habilitada adyacente a su casilla inicial, se provoca una oportunidad.</p><p>El defensor elige una de esas criaturas; si hay una sola, se elige automáticamente. Con un dado, 1–2 falla y 3–6 causa 1 de daño. No gasta su ataque normal.</p><p>Si la criatura que se mueve queda destruida, no completa el movimiento; algunas defensas pueden evitar el daño o la destrucción. Astral no provoca oportunidad; estar en diagonal o pasar junto a un enemigo durante el recorrido tampoco la provoca.</p><p>Si sobrevive, Hemorragia pendiente causa daño antes de completar el movimiento. El movimiento Astral también puede sufrir Hemorragia.</p>
    <h3>Objetivos de ataque</h3><p>El alcance físico alcanza criaturas enemigas ortogonalmente adyacentes; el mental, criaturas enemigas en la misma columna. Para atacar al Mago, el alcance físico necesita la Retaguardia enemiga y el mental puede hacerlo desde cualquier fila. Una criatura defensora en esa columna bloquea el ataque al Mago. El daño físico reduce Vida; el mental, Cordura. Las criaturas reciben ambos en su RES.</p>
    <h3>Orden de un ataque</h3><ol><li>Se elige objetivo legal; Centro de atención puede interceptar antes de tirar. Se tira el dado de ataque.</li><li>Se comprueba la evasión aplicable. Si el objetivo esquiva, evita ese golpe y su efecto; algunos equipos tienen golpes adicionales propios.</li><li>Se calcula el daño, incluidas defensas y modificaciones aplicables; Guardia y las transferencias pueden modificar el golpe. El daño y la destrucción se aplican inmediatamente, junto con las reacciones de los equipos.</li><li>Se comprueba la victoria; si la partida continúa y se cumplen las condiciones, se aplica el efecto válido del ataque. Después se resuelven las recuperaciones pendientes, luego las elecciones de Reencarnación y finalmente las continuaciones de cadena.</li></ol>
    <p>Con 1–2 se aplica ATK sin efecto; con 3–5, ATK y un efecto válido para criaturas originales. Las criaturas con efecto impreso lo activan con 4–5. Con 6 hay crítico: físico suma 2 de daño físico; mental descarta una carta de mayor costo de la mano rival. El crítico no suma efecto normal. El equipo puede modificar el tipo del crítico: consulta el detalle de la carta.</p>
    <p>Centro intercepta solo ataques contra criaturas y, si hay varios protectores legales, prevalece la casilla menor. Chivo expiatorio y Promesa de los Caballeros transfieren daño, no estados ni otra redistribución; el efecto conserva su objetivo original. Sin destinatario elegible, el daño se aplica normalmente. Oportunidad ignora Guardia, Chivo, Promesa y Centro, pero puede activar Falsa promesa. La destrucción puede evitarse por efectos como Corona o Falsa promesa.</p>
    <h3>Efectos de ataque</h3><p>Los efectos persistentes aparecen junto a la criatura o al Mago; Empuje y Amnesia son inmediatos. Consulta Colección completa y el detalle de cada carta para sus condiciones y equipos.</p><div class="effect-reference">${Object.entries(effectHelp).map(([id, description]) => `<p>${effectIcon(id as Effect)} <b>${effectNames[id as Effect]}</b> ${description}</p>`).join('')}</div>
    <h3>Reencarnación y cadenas</h3><p>Una Híbrida destruida puede reencarnar pagando 1 Materia y 1 Foco: vuelve a una de las últimas tres posiciones del mazo; si no se paga, va al cementerio. Planificador necesita que el primer ataque acierte para abrir la cadena. Cada continuación ataca un objetivo legal distinto; si esquiva, queda consumido y la cadena puede seguir con otro objetivo legal sin visitar.</p>
    <h3>Desempate</h3><p>Si ambos pierden simultáneamente, gana la otra barra más alta. Si igualan, ambos tiran D6 hasta desempatar.</p>
    <h3>Bot aleatorio</h3><p>En Despliegue elige entre pasar y cada carta jugable, y después una variante legal. En Desguazar y Maniobra elige entre pasar y cada acción legal. En Combate elige entre pasar y cada pareja de atacante y objetivo, y después el tipo de ataque. Recalcula las opciones tras cada acción.</p>`, true);
}

function showDeck(myDeck = false): void {
  const live = new Set(LIVE_CARDS.map(card => card.id));
  const roster = Object.values(CARD_BY_ID).filter(card => !myDeck || initialDeck.includes(card.id as CardId)).sort((a, b) => a.name.localeCompare(b.name, 'es'));
  const kinds = { creature: 'Criatura', spell: 'Hechizo', equipment: 'Equipamiento' } as const;
  const kindIcon = (kind: keyof typeof kinds) => `<span aria-hidden="true">${kind === 'creature' ? '♟' : kind === 'spell' ? '✦' : '⚔'}</span>`;
  dialog(myDeck ? 'Mazo inicial' : 'Colección completa', `${myDeck ? '<p>Composición inicial compartida, sin orden ni manos.</p>' : '<p>198 fichas de referencia: 156 diseños vigentes y 42 históricos.</p>'}<div class="deck-filters"><fieldset><legend>Tipo de carta</legend><div>${(Object.keys(kinds) as (keyof typeof kinds)[]).map(kind => `<button class="btn btn-sm" type="button" data-kind-filter="${kind}" aria-pressed="true">${kindIcon(kind)} ${kinds[kind]}</button>`).join('')}</div></fieldset><fieldset><legend>Categoría</legend><div>${(['body', 'mind', 'hybrid'] as const).map(family => `<button class="btn btn-sm" type="button" data-family-filter="${family}" aria-pressed="true">${glyph({ family } as CardDefinition)} ${names[family]}</button>`).join('')}</div></fieldset></div><p data-catalog-count></p><div data-catalog-list>${roster.map(card => `<article class="reference-card ${card.family}" data-family="${card.family}" data-kind="${card.kind}"><p>${live.has(card.id as CardId) ? 'Vigente' : 'Histórica'}</p>${cardReference(card)}${myDeck ? `<p>${initialDeck.filter(id => id === card.id).length} ${initialDeck.filter(id => id === card.id).length === 1 ? 'copia' : 'copias'}</p>` : ''}</article>`).join('')}</div>`, true);
  const sheet = document.querySelector<HTMLDialogElement>('#reference-dialog')!;
  const update = () => {
    const families = new Set([...sheet.querySelectorAll<HTMLButtonElement>('[data-family-filter][aria-pressed="true"]')].map(button => button.dataset.familyFilter));
    const selectedKinds = new Set([...sheet.querySelectorAll<HTMLButtonElement>('[data-kind-filter][aria-pressed="true"]')].map(button => button.dataset.kindFilter));
    let count = 0;
    sheet.querySelectorAll<HTMLElement>('[data-catalog-list] article').forEach(article => {
      article.hidden = !families.has(article.dataset.family) || !selectedKinds.has(article.dataset.kind);
      if (!article.hidden) count++;
    });
    sheet.querySelector('[data-catalog-count]')!.textContent = `${count} diseños`;
  };
  sheet.addEventListener('click', event => {
    const button = (event.target as Element).closest<HTMLButtonElement>('[data-family-filter], [data-kind-filter]');
    if (!button) return;
    button.setAttribute('aria-pressed', String(button.getAttribute('aria-pressed') !== 'true'));
    update();
  });
  update();
}

app.addEventListener('input', event => {
  if (event.target instanceof HTMLInputElement) {
    event.target.setCustomValidity('');
    if (event.target.matches('[data-spectator-speed]')) {
      const index = Number(event.target.value);
      if (Number.isInteger(index) && index >= 0 && index < spectatorSpeeds.length) {
        spectatorSpeed = index;
        const value = `x${spectatorSpeeds[index]}`;
        event.target.setAttribute('aria-valuetext', value);
        const output = app.querySelector('[data-spectator-speed-value]');
        if (output) output.textContent = value;
      }
    }
  }
});
app.addEventListener('change', event => {
  if (!(event.target instanceof HTMLSelectElement) || event.target.id !== 'bot-difficulty') return;
  const select = event.target;
  const level = BOT_DIFFICULTIES.find(item => item.id === select.value);
  if (!level || select.selectedOptions[0]?.disabled) return;
  botDifficulty = level.id;
  app.querySelector('#bot-description')!.textContent = level.description;
});
app.addEventListener('submit', event => {
  if (!(event.target instanceof HTMLFormElement)) return;
  if (event.target.matches('[data-spectator-setup]')) {
    event.preventDefault();
    const form = event.target;
    const choices = ([0, 1] as const).map(owner => BOT_DIFFICULTIES.find(level => level.id === form.querySelector<HTMLSelectElement>(`[name="bot-${owner}"]`)?.value)?.id);
    if (!choices[0] || !choices[1]) return;
    spectatorBots = [choices[0], choices[1]];
    spectatorSetup = false; spectator = true;
    start('bot');
    return;
  }
  if (event.target.matches('[data-bot-setup]')) {
    event.preventDefault();
    const select = event.target.querySelector<HTMLSelectElement>('#bot-difficulty');
    const level = BOT_DIFFICULTIES.find(item => item.id === select?.value);
    if (!level || select?.selectedOptions[0]?.disabled) return;
    botDifficulty = level.id;
    botSetup = false;
    start('bot');
    return;
  }
  if (!event.target.matches('[data-local-setup]')) return;
  event.preventDefault();
  const inputs = [...event.target.querySelectorAll<HTMLInputElement>('input')];
  for (const input of inputs) input.setCustomValidity(input.value.trim() ? '' : 'Escribe un nombre.');
  if (event.target.reportValidity()) start('hotseat');
});
app.addEventListener('keydown', event => {
  const toggle = app.querySelector<HTMLButtonElement>('[data-menu][aria-expanded="true"]');
  if (event.key === 'Escape' && toggle && !document.querySelector('dialog[open]')) {
    toggle.setAttribute('aria-expanded', 'false');
    toggle.focus();
  }
});
app.addEventListener('click', event => {
  const element = (event.target as Element).closest<HTMLElement>('[data-menu],[data-mobile-actions],[data-mobile-focus],[data-start],[data-setup-back],[data-cancel-selection],[data-ready],[data-rules],[data-deck],[data-my-deck],[data-info-card],[data-roll-next],[data-restart],[data-exit],[data-home],[data-action],[data-select-card],[data-cell],[data-attack-type],[data-zone],[data-spectator-previous],[data-spectator-pause],[data-spectator-step]');
  if (!element) return;
  event.preventDefault();
  const presented = (spectator ? spectatorHistory[spectatorCursor]?.game : undefined) ?? game;
  if ('menu' in element.dataset) {
    element.setAttribute('aria-expanded', String(element.getAttribute('aria-expanded') !== 'true'));
    return;
  }
  if ('mobileActions' in element.dataset) {
    if (element.dataset.mobileActions === 'hand') { app.querySelector<HTMLElement>('.hand-panel[data-hand-owner]')?.focus(); return; }
    const panel = app.querySelector<HTMLElement>('.command-panel');
    (element.dataset.mobileActions === 'recharge' ? panel?.querySelectorAll<HTMLElement>('[data-action]')[2] : panel?.querySelector<HTMLElement>('button:not(:disabled), input:not(:disabled)'))?.focus();
    if (!panel?.contains(document.activeElement)) panel?.focus();
    return;
  }
  if ('mobileFocus' in element.dataset) {
    app.querySelector<HTMLElement>(element.dataset.mobileFocus === 'board' ? '.tactical-board' : '.hand-panel[data-hand-owner]')?.focus();
    return;
  }
  if ('start' in element.dataset) {
    if (element.dataset.start === 'spectator') { spectatorSetup = true; render(); }
    else if (element.dataset.start === 'hotseat') { localSetup = true; render(); }
    else { botSetup = true; render(); }
    return;
  }
  if ('setupBack' in element.dataset || ('home' in element.dataset && !game)) { localSetup = false; botSetup = false; spectatorSetup = false; render(); return; }
  if ('rules' in element.dataset) { showRules(); return; }
  if ('deck' in element.dataset) { showDeck(); return; }
  if ('myDeck' in element.dataset && game) { showDeck(true); return; }
  if ('infoCard' in element.dataset) {
    const card = CARD_BY_ID[element.dataset.infoCard!];
    if (card) dialog(`Información · ${card.name}`, cardReference(card, presented && !spectator ? privateHandOwner(presented, viewer) : undefined));
    return;
  }
  if ('rollNext' in element.dataset && shownRoll && rollRevealed) { advanceRoll(); return; }
  if ('ready' in element.dataset && game && !shownRoll && !spectator) { viewer = decisionOwner(game); render(); scheduleBot(); return; }
  if ('home' in element.dataset && !game) return;
  if ('restart' in element.dataset && game) {
    if (game.phase === 'finished') start(game.mode); else confirmRestart();
    return;
  }
  if (('exit' in element.dataset || 'home' in element.dataset) && game) {
    if (game.phase === 'finished') exitMatch(); else confirmExit();
    return;
  }
  if (spectator && ('spectatorPrevious' in element.dataset || 'spectatorPause' in element.dataset || 'spectatorStep' in element.dataset)) {
    clearTimeout(botTimer); cancelBotWorker();
    if ('spectatorPrevious' in element.dataset && spectatorCursor > 0) { spectatorPaused = true; spectatorStep = false; spectatorCursor--; }
    else if ('spectatorPause' in element.dataset) { spectatorPaused = !spectatorPaused; spectatorStep = false; }
    else if ('spectatorStep' in element.dataset && spectatorPaused && !spectatorStep) spectatorStep = true;
    render(); scheduleBot(); return;
  }
  if (!game || shownRoll || (game.mode === 'hotseat' && viewer === undefined && game.phase !== 'finished')) return;
  if ('cancelSelection' in element.dataset) { resetSelection(); render(); return; }
  if ('zone' in element.dataset) {
    const player = presented!.players[Number(element.dataset.zone) as Owner];
    const zone = element.dataset.zoneKind === 'exile' ? 'exile' : 'grave';
    dialog(`${zone === 'grave' ? 'Cementerio' : 'Exilio'} · ${player.name}`, publicZone(player[zone], card => cardFace(card, Number(element.dataset.zone) as Owner)));
    return;
  }
  if (spectator) return;
  if (game.mode === 'bot' && decisionOwner(game) === 1) return;
  if ('action' in element.dataset) {
    const action = legalActions(game)[Number(element.dataset.action)];
    if (phaseNotice || (game.phase === 'discard' && action?.type === 'end')) return;
    if (action) perform(action); return;
  }
  if ('selectCard' in element.dataset) {
    const uid = element.dataset.selectCard!;
    if (privateHandOwner(game, viewer) === undefined) return;
    resetSelection(); selectedCard = uid; render();
    if (event.detail !== 0 && typeof matchMedia === 'function' && matchMedia('(max-width: 800px)').matches && !foreground) app.querySelector<HTMLElement>('.board-cell.legal-cell')?.scrollIntoView({ block: 'center', behavior: 'instant' });
    return;
  }
  if ('attackType' in element.dataset) { attackType = element.dataset.attackType as AttackType; render(); return; }
  if ('cell' in element.dataset) {
    const cell = Number(element.dataset.cell);
    const candidates = selectionActions();
    const card = game.players[decisionOwner(game)].hand.find(c => c.uid === selectedCard);
    if (card && CARD_BY_ID[card.id].kind === 'spell' && castSource === undefined && candidates.some(action => action.source === cell)) {
      castSource = cell;
      const resolved = selectionActions();
      if (resolved.length === 1 && resolved[0].target === undefined) { perform(resolved[0]); return; }
      render(); return;
    }
    const piece = game.units.find(unit => unit.cell === cell);
    const matches = candidates.filter(action => action.cell === cell || (piece && (action.target === piece.card.uid || (action.type === 'opportunity' && action.unit === piece.card.uid))));
    if (piece && matches.filter(action => action.type === 'attack').length > 1) { attackTarget = piece.card.uid; render(); return; }
    if (matches.length > 1 && matches.some(action => action.choice || action.recast)) { render(); return; }
    const action = matches[0];
    if (action) { perform(action); return; }
    resetSelection(); selectedUnit = piece?.card.uid; render();
  }
});

render();
