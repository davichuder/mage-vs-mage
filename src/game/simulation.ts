import { BOT_DIFFICULTIES, chooseBotAction } from './bots.ts';
import type { BotDifficulty } from './bots.ts';
import { applyAction, createGame, createLiveGame, decisionOwner } from './engine.ts';
import type { Action, Game, Owner, Rng } from './engine.ts';
import { createMatchObserver, createMatchStats, describe, matchSnapshot, trackTransition } from './statistics.ts';
import type { MatchSnapshot } from './statistics.ts';
import { PLAYABLE_CARD_BY_ID as CARDS } from './cards.ts';
import type { CardId } from './cards.ts';

export const LAB_PRESETS = [
  { gamesPerPair: 30, margin: 17.9 }, { gamesPerPair: 97, margin: 10 },
  { gamesPerPair: 385, margin: 5 }, { gamesPerPair: 9604, margin: 1 },
] as const;

export interface BatchConfig {
  gamesPerPair: typeof LAB_PRESETS[number]['gamesPerPair'];
  seed: number;
  bots?: [BotDifficulty, BotDifficulty];
}
export interface MatchJob { index: number; seed: number; bots: [BotDifficulty, BotDifficulty] }
export interface MatchRecord extends MatchJob {
  status: 'completed' | 'failed' | 'limited' | 'cancelled';
  snapshot?: MatchSnapshot;
  error?: string;
}

const validBot = (bot: string) => BOT_DIFFICULTIES.some(item => item.id === bot);

export function seededRng(seed: number): Rng {
  let value = seed >>> 0;
  return () => { value = (Math.imul(value, 1664525) + 1013904223) >>> 0; return value / 4294967296; };
}

export function batchAttempts(config: BatchConfig): number {
  if (!LAB_PRESETS.some(preset => preset.gamesPerPair === config.gamesPerPair)) throw new Error('Unsupported batch size');
  if (!Number.isInteger(config.seed) || config.seed < 0 || config.seed > 0xffffffff) throw new Error('Invalid seed');
  if (config.bots && (config.bots.length !== 2 || !config.bots.every(validBot))) throw new Error('Invalid bot pairing');
  return config.gamesPerPair * (config.bots ? (config.bots[0] === config.bots[1] ? 1 : 2) : BOT_DIFFICULTIES.length ** 2);
}

export function planBatch(config: BatchConfig, liveDeck = false): MatchJob[] {
  batchAttempts(config);
  const ids = BOT_DIFFICULTIES.map(bot => bot.id);
  const pairs: [BotDifficulty, BotDifficulty][] = config.bots ? [[...config.bots]]
    : ids.flatMap((a, index) => ids.slice(index).map(b => [a, b] as [BotDifficulty, BotDifficulty]));
  const jobs: MatchJob[] = [];
  // Interleave pairings so even a cancelled tournament samples every matchup early.
  for (let round = 0; round < config.gamesPerPair; round++) {
    pairs.forEach(([a, b], pair) => {
      const seed = (config.seed + Math.imul(pair, 0x9e3779b9) + round) >>> 0;
      const first = (liveDeck ? createLiveGame : createGame)('bot', seededRng(seed), [a, b]).active;
      for (const starter of a === b ? [a] : [a, b]) {
        const bots: [BotDifficulty, BotDifficulty] = first === 0
          ? [starter, starter === a ? b : a] : [starter === a ? b : a, starter];
        jobs.push({ index: jobs.length, seed, bots });
      }
    });
  }
  return jobs;
}

export interface SimulationOptions {
  maxActions?: number;
  yieldEvery?: number;
  shouldCancel?: () => boolean;
  onProgress?: (snapshot: MatchSnapshot) => void;
  chooseAction?: (game: Game, bot: BotDifficulty, rng: Rng) => Action | undefined;
  recipe?: readonly CardId[];
  openingBonus?: boolean;
  liveDeck?: boolean;
}

export async function simulateMatch(job: MatchJob, options: SimulationOptions = {}): Promise<MatchRecord> {
  const maxActions = options.maxActions ?? 10000, yieldEvery = options.yieldEvery ?? 8;
  if (!Number.isInteger(maxActions) || maxActions < 1 || maxActions > 10000) throw new Error('Invalid action limit');
  if (!Number.isInteger(yieldEvery) || yieldEvery < 1) throw new Error('Invalid yield interval');
  if (job.bots.length !== 2 || !job.bots.every(validBot)) throw new Error('Invalid bot pairing');
  const rng = seededRng(job.seed), botRng = seededRng(job.seed ^ 0xa5a5a5a5);
  const game = (options.liveDeck ? createLiveGame : createGame)('bot', rng, [job.bots[0], job.bots[1]], options.recipe, options.openingBonus);
  const stats = createMatchStats(game);
  const observer = createMatchObserver(stats);
  let current = game;
  const finish = (status: MatchRecord['status'], error?: string): MatchRecord => ({
    ...job, bots: [...job.bots], status, snapshot: matchSnapshot(current, stats), ...(error ? { error } : {}),
  });
  try {
    while (current.phase !== 'finished') {
      if (options.shouldCancel?.()) return finish('cancelled');
      if (!current.pending && current.phase === 'discard' && current.players[current.active].hand.length <= 7) {
        current = applyAction(current, { type: 'end' }, rng, observer);
        continue;
      }
      if (stats.actions >= maxActions) return finish('limited', 'Action limit reached');
      const bot = job.bots[decisionOwner(current)];
      // No fallback: results always measure the requested policy, or an explicit failure.
      const action = (options.chooseAction ?? chooseBotAction)(current, bot, botRng);
      if (!action) return finish('failed', 'Bot returned no action for a live game');
      const next = applyAction(current, action, rng, observer);
      trackTransition(stats, current, next, action);
      current = next;
      // Headless matches do not retain the growing presentation history.
      current.log = []; current.rolls = [];
      if (stats.actions % yieldEvery === 0) {
        options.onProgress?.(matchSnapshot(current, stats));
        await new Promise<void>(resolve => setTimeout(resolve, 0));
      }
    }
    return finish('completed');
  } catch (error) {
    return finish('failed', error instanceof Error ? error.message.slice(0, 240) : 'Unknown simulation failure');
  }
}

export interface BotFilter { opponent?: BotDifficulty; side?: Owner; starts?: boolean }

export function summarizeBot(records: readonly MatchRecord[], bot: BotDifficulty | undefined, filter: BotFilter = {}) {
  const poolsMirrors = bot !== undefined && filter.side === undefined && filter.starts === undefined
    && (filter.opponent === undefined || filter.opponent === bot);
  const metrics: Record<'turns' | 'health' | 'sanity' | 'summoned' | 'destroyed', number[]> = {
    turns: [], health: [], sanity: [], summoned: [], destroyed: [],
  };
  let wins = 0, losses = 0, failed = 0, limited = 0, cancelled = 0;
  let maxWinStreak = 0, maxLossStreak = 0;
  let currentStreak: { kind: 'win' | 'loss' | null; count: number } = { kind: null, count: 0 };
  const streaks: Record<'win' | 'loss', number[]> = { win: [], loss: [] };
  const closeStreak = () => { if (currentStreak.kind) streaks[currentStreak.kind].push(currentStreak.count); };
  const breakStreak = () => { closeStreak(); currentStreak = { kind: null, count: 0 }; };
  const evolution: { game: number; winRate: number }[] = [];
  const actionKeys = ['spells', 'equipment', 'scraps', 'discards'] as const;
  const actionSamples = { spells: [] as number[], equipment: [] as number[], scraps: [] as number[], discards: [] as number[] };
  const normalized = { spells: [] as number[], equipment: [] as number[], scraps: [] as number[], discards: [] as number[] };
  const plays: Partial<Record<CardId, number>> = {};
  let observedActions = 0;
  for (const record of [...records].sort((a, b) => a.index - b.index)) {
    const pooledMirror = poolsMirrors && record.bots[0] === bot && record.bots[1] === bot;
    if (pooledMirror) breakStreak();
    for (const owner of [0, 1] as const) {
      if ((bot !== undefined && record.bots[owner] !== bot) || (filter.side !== undefined && filter.side !== owner)) continue;
      if (filter.opponent !== undefined && record.bots[1 - owner] !== filter.opponent) continue;
      if (filter.starts !== undefined && (!record.snapshot || (record.snapshot.first === owner) !== filter.starts)) continue;
      if (record.status !== 'completed' || record.snapshot?.winner === undefined) {
        if (record.status === 'limited') limited++;
        else if (record.status === 'cancelled') cancelled++;
        else failed++;
        breakStreak();
        continue;
      }
      const snapshot = record.snapshot;
      const player = snapshot.players[owner];
      const won = snapshot.winner === owner;
      if (won) wins++; else losses++;
      if (!pooledMirror) {
        const kind = won ? 'win' : 'loss';
        if (currentStreak.kind !== kind) closeStreak();
        currentStreak = { kind, count: currentStreak.kind === kind ? currentStreak.count + 1 : 1 };
        maxWinStreak = Math.max(maxWinStreak, won ? currentStreak.count : 0);
        maxLossStreak = Math.max(maxLossStreak, !won ? currentStreak.count : 0);
      }
      metrics.turns.push(snapshot.turns);
      for (const key of ['health', 'sanity', 'summoned', 'destroyed'] as const) metrics[key].push(player[key]);
      if (player.cardActions) {
        observedActions++;
        for (const key of actionKeys) {
          actionSamples[key].push(player.cardActions[key]);
          if (player.turns > 0) normalized[key].push(player.cardActions[key] * 10 / player.turns);
        }
        for (const [id, count] of Object.entries(player.cardActions.plays) as [CardId, number][]) plays[id] = (plays[id] ?? 0) + count;
      }
      evolution.push({ game: record.index + 1, winRate: wins / (wins + losses) });
    }
  }
  closeStreak();
  return {
    completed: wins + losses, wins, losses, winRate: wins + losses ? wins / (wins + losses) : null,
    failed, limited, cancelled, maxWinStreak, maxLossStreak, currentStreak, evolution,
    turns: describe(metrics.turns), health: describe(metrics.health), sanity: describe(metrics.sanity),
    summoned: describe(metrics.summoned), destroyed: describe(metrics.destroyed),
    winStreaks: describe(streaks.win), lossStreaks: describe(streaks.loss),
    cardActions: {
      observations: observedActions,
      spells: describe(actionSamples.spells), equipment: describe(actionSamples.equipment),
      scraps: describe(actionSamples.scraps), discards: describe(actionSamples.discards),
      per10Turns: { spells: describe(normalized.spells), equipment: describe(normalized.equipment), scraps: describe(normalized.scraps), discards: describe(normalized.discards) },
      top: Object.fromEntries((['creature', 'spell', 'equipment'] as const).map(kind => [kind,
        (Object.entries(plays) as [CardId, number][]).filter(([id]) => CARDS[id].kind === kind)
          .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, bot === undefined ? 10 : 5).map(([id, count]) => ({ id, count }))
      ])) as Record<'creature' | 'spell' | 'equipment', { id: CardId; count: number }[]>,
    },
  };
}
