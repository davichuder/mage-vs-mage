import { PLAYABLE_CARD_BY_ID as CARDS } from './cards.ts';
import type { CardId } from './cards.ts';
import { decisionOwner } from './engine.ts';
import type { Action, Game, MatchObserver, Owner } from './engine.ts';

export interface CardActions {
  spells: number;
  equipment: number;
  scraps: number;
  discards: number;
  plays: Partial<Record<CardId, number>>;
}

export interface MatchStats {
  first: Owner;
  actions: number;
  summoned: [number, number];
  destroyed: [number, number];
  cardActions: [CardActions, CardActions];
  actionsObserved: boolean;
  telemetry?: MatchTelemetry;
}

export interface MatchTelemetry {
  firstDamageTurn: [number | null, number | null];
  presence: [{ sum: number; samples: number }, { sum: number; samples: number }];
  winReason?: 'health' | 'sanity' | 'both' | 'double-defeat';
}

export interface PlayerSnapshot {
  name: string;
  health: number;
  sanity: number;
  turns: number;
  summoned: number;
  destroyed: number;
  cardActions?: CardActions;
}

export interface MatchSnapshot {
  first: Owner;
  winner?: Owner;
  turns: number;
  actions: number;
  players: [PlayerSnapshot, PlayerSnapshot];
  telemetry?: MatchTelemetry;
}

export function createMatchStats(game: Game): MatchStats {
  const empty = (): CardActions => ({ spells: 0, equipment: 0, scraps: 0, discards: 0, plays: {} });
  return { first: game.active, actions: 0, summoned: [0, 0], destroyed: [0, 0], cardActions: [empty(), empty()], actionsObserved: true };
}

export function createMatchObserver(stats: MatchStats): MatchObserver {
  const telemetry = stats.telemetry ??= { firstDamageTurn: [null, null], presence: [{ sum: 0, samples: 0 }, { sum: 0, samples: 0 }] };
  return {
    mageDamage(owner, turn) { telemetry.firstDamageTurn[owner] ??= turn; },
    turnEnd(owner, creatures) {
      const sample = telemetry.presence[owner];
      sample.sum += creatures; sample.samples++;
    },
  };
}

// Observe committed transitions only, never speculative bot search states.
export function trackTransition(stats: MatchStats, before: Game, after: Game, action?: Action): void {
  const owner = decisionOwner(before);
  const played = action?.type === 'play' ? before.players[owner].hand.find(item => item.uid === action.card) : undefined;
  const resolved = action?.recast ? before.players[owner].grave.find(item => item.uid === action.recast) : played;
  const effect = resolved && CARDS[resolved.id].spellEffect;
  const withdrawn = effect === 'relay' || effect === 'bounce-enemy' || effect === 'bounce-ally' ? action?.target : undefined;
  const previous = new Set(before.units.map(unit => unit.card.uid));
  const current = new Set(after.units.map(unit => unit.card.uid));
  for (const unit of after.units) if (!previous.has(unit.card.uid)) stats.summoned[unit.owner]++;
  for (const unit of before.units) if (unit.card.uid !== withdrawn && !current.has(unit.card.uid)) stats.destroyed[unit.owner]++;
  if (!action) stats.actionsObserved = false;
  else {
    const counters = stats.cardActions[owner];
    if (action.type === 'scrap') counters.scraps++;
    if (action.type === 'discard') counters.discards++;
    if (action.type === 'play') {
      if (played) {
        counters.plays[played.id] = (counters.plays[played.id] ?? 0) + 1;
        if (CARDS[played.id].kind === 'spell') counters.spells++;
        if (CARDS[played.id].kind === 'equipment') counters.equipment++;
      } else stats.actionsObserved = false;
    }
  }
  stats.actions++;
}

export function matchSnapshot(game: Game, stats: MatchStats): MatchSnapshot {
  const telemetry = structuredClone(stats.telemetry);
  if (telemetry && game.phase === 'finished' && game.winner !== undefined) {
    const loser = game.players[game.winner === 0 ? 1 : 0];
    const winner = game.players[game.winner];
    if (winner.health <= 0 || winner.sanity <= 0) telemetry.winReason = 'double-defeat';
    else if (loser.health <= 0 && loser.sanity <= 0) telemetry.winReason = 'both';
    else if (loser.health <= 0) telemetry.winReason = 'health';
    else if (loser.sanity <= 0) telemetry.winReason = 'sanity';
  }
  return {
    ...(telemetry ? { telemetry } : {}),
    first: stats.first, winner: game.winner, turns: game.turn, actions: stats.actions,
    players: game.players.map((player, owner) => ({
      name: player.name, health: player.health, sanity: player.sanity, turns: player.turns,
      summoned: stats.summoned[owner], destroyed: stats.destroyed[owner],
      ...(stats.actionsObserved ? { cardActions: structuredClone(stats.cardActions[owner]) } : {}),
    })) as [PlayerSnapshot, PlayerSnapshot],
  };
}

export interface Distribution {
  count: number;
  min: number | null;
  max: number | null;
  mean: number | null;
  median: number | null;
  std: number | null;
  q1: number | null;
  q3: number | null;
  iqr: number | null;
}

export function wilson95(wins: number, count: number): [number, number] | null {
  if (!count) return null;
  const p = wins / count, z = 1.95996398454, z2 = z * z;
  const denominator = 1 + z2 / count;
  const center = p + z2 / (2 * count);
  const offset = z * Math.sqrt(p * (1 - p) / count + z2 / (4 * count * count));
  return [Math.max(0, (center - offset) / denominator), Math.min(1, (center + offset) / denominator)];
}

/** Population deviation and linearly interpolated quantiles (index = (n - 1) * p). */
export function describe(values: readonly number[]): Distribution {
  if (values.some(value => !Number.isFinite(value))) throw new Error('Observations must be finite');
  const sorted = [...values].sort((a, b) => a - b);
  const count = sorted.length;
  if (!count) return { count, min: null, max: null, mean: null, median: null, std: null, q1: null, q3: null, iqr: null };
  const quantile = (p: number) => {
    const index = (count - 1) * p;
    const lower = Math.floor(index);
    return sorted[lower] + (sorted[Math.ceil(index)] - sorted[lower]) * (index - lower);
  };
  const mean = sorted.reduce((sum, value) => sum + value, 0) / count;
  const q1 = quantile(0.25), q3 = quantile(0.75);
  return {
    count, min: sorted[0], max: sorted[count - 1], mean, median: quantile(0.5),
    std: Math.sqrt(sorted.reduce((sum, value) => sum + (value - mean) ** 2, 0) / count),
    q1, q3, iqr: q3 - q1,
  };
}
