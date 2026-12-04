import { decisionOwner, legalActions } from './engine.ts';
import type { Action, Game, Rng, Unit } from './engine.ts';
import type { CardInstance } from './cards.ts';
import { chooseEasyAction } from './bots/easy.ts';
import { chooseMediumAction } from './bots/medium.ts';
import { chooseHardAction } from './bots/hard.ts';
import { chooseVeryHardAction } from './bots/very-hard.ts';
import type { BotObservation, MediumObservation } from './bots/types.ts';

export const BOT_DIFFICULTIES = [
  { id: 'easy', label: 'Muy fácil', description: 'Elige al azar entre las opciones legales, sin estrategia.' },
  { id: 'easy-guided', label: 'Fácil', description: 'Combina decisiones al azar con jugadas guiadas, especialmente en combate.' },
  { id: 'medium', label: 'Medio', description: 'Favorece jugadas útiles con azar ponderado, usando su mano y la información pública.' },
  { id: 'hard', label: 'Difícil', description: 'Planifica jugadas cortas y respuestas públicas, con azar entre las mejores opciones y sin información oculta.' },
  { id: 'very-hard', label: 'Muy difícil', description: 'Planifica secuencias y respuestas públicas con límites de búsqueda, sin información oculta.' },
] as const;
export type BotDifficulty = typeof BOT_DIFFICULTIES[number]['id'];

// Only these trusted adapters receive Game; strategies receive detached whitelists.
const decisionAdapters: Record<BotDifficulty, (game: Game, rng: Rng) => Action | undefined> = {
  easy: (game, rng) => chooseEasyAction(botObservation(game), rng),
  'easy-guided': (game, rng) => rng() < (game.phase === 'combat' ? 0.72 : 0.32)
    ? chooseMediumAction(mediumObservation(game), rng, false) : chooseEasyAction(botObservation(game), rng),
  medium: (game, rng) => chooseMediumAction(mediumObservation(game), rng),
  hard: (game, rng) => chooseHardAction(mediumObservation(game), rng),
  'very-hard': (game, rng) => chooseVeryHardAction(mediumObservation(game), rng),
};
const actionFields = new Set(['type', 'choice', 'card', 'unit', 'target', 'item', 'recast', 'cell', 'source', 'path', 'attackType', 'effect']);

export function botObservation(game: Game): BotObservation {
  return {
    phase: game.phase,
    reacting: game.pending !== undefined,
    actions: legalActions(game).map(action => Object.fromEntries(
      Object.entries(action).filter(([field]) => actionFields.has(field)).map(([field, value]) => [
        field, field === 'path' ? [...value] : value,
      ]),
    ) as Action),
  };
}

export function chooseBotAction(game: Game, difficulty: BotDifficulty, rng: Rng = Math.random): Action | undefined {
  if (!Object.hasOwn(decisionAdapters, difficulty)) throw new Error('Unsupported bot difficulty');
  if (!game.pending && game.phase === 'discard' && game.players[game.active].hand.length <= 7) return { type: 'end' };
  // The final decision replaces the former completed-discard decision; retain its policy and RNG use.
  const decisionGame = difficulty !== 'very-hard' && !game.pending && game.phase === 'end-turn' ? { ...game, phase: 'discard' as const } : game;
  return decisionAdapters[difficulty](decisionGame, rng);
}

const knownCard = ({ uid, id }: CardInstance): CardInstance => ({ uid, id });

function publicMovementTimers(state: Unit['printed']): { printed?: Unit['printed'] } {
  if (!state) return {};
  const { anchor, overstimulate, bloodlust, 'purifying-flame': flame } = state;
  if (typeof anchor !== 'number' && typeof overstimulate !== 'number' && !(typeof bloodlust === 'number' && bloodlust > 0) && !(typeof flame === 'number' && flame > 0) && !(['guard', 'scapegoat', 'knights-promise', 'spotlight', 'false-promise', 'doomed'] as const).some(key => typeof state[key] === 'number')) return {};
  return { printed: {
    ...(typeof anchor === 'number' ? { anchor } : {}),
    ...(typeof overstimulate === 'number' ? { overstimulate } : {}),
    ...(typeof bloodlust === 'number' && bloodlust > 0 ? { bloodlust } : {}),
    ...(typeof flame === 'number' && flame > 0 ? { 'purifying-flame': flame } : {}),
    ...Object.fromEntries((['guard', 'scapegoat', 'knights-promise', 'spotlight', 'false-promise', 'doomed'] as const).flatMap(key => typeof state[key] === 'number' ? [[key, state[key]]] : [])),
  } };
}

export function mediumObservation(game: Game): MediumObservation {
  const owner = decisionOwner(game);
  const pending = game.pending;
  return {
    ...botObservation(game),
    owner,
    hand: game.players[owner].hand.map(knownCard),
    players: game.players.map(player => ({
      health: player.health, sanity: player.sanity, matter: player.matter, focus: player.focus,
      turns: player.turns, delirium: player.delirium, handCount: player.hand.length,
      deckCount: player.deck.length, grave: player.grave.map(knownCard),
    })) as MediumObservation['players'],
    units: game.units.map(unit => ({
      card: knownCard(unit.card), owner: unit.owner, cell: unit.cell, bornOn: unit.bornOn,
      damage: unit.damage, resPenalty: unit.resPenalty, moved: unit.moved, attacked: unit.attacked,
      stunUntil: unit.stunUntil, bleedOn: unit.bleedOn,
      equipment: unit.equipment ? knownCard(unit.equipment) : undefined,
      ...(unit.extraEquipment?.length ? { extraEquipment: unit.extraEquipment.map(knownCard) } : {}),
      ...(typeof unit.tarascaRes === 'number' && unit.tarascaRes > 0 ? { tarascaRes: unit.tarascaRes } : {}),
      ...(unit.astralReady === undefined ? {} : { astralReady: unit.astralReady }),
      ...(unit.evadeUsed === undefined ? {} : { evadeUsed: unit.evadeUsed }),
      ...(unit.evadeAttempts === undefined ? {} : { evadeAttempts: unit.evadeAttempts }),
      ...(unit.statusShieldUsed === undefined ? {} : { statusShieldUsed: unit.statusShieldUsed }),
      ...(unit.fractured === true ? { fractured: true as const } : {}),
      ...(unit.warded === true ? { warded: true as const } : {}),
      ...(unit.mirrorAttack === true ? { mirrorAttack: true as const } : {}),
      ...(unit.resBonus !== undefined ? { resBonus: unit.resBonus } : {}),
      ...(unit.weakenUntil ? { weakenUntil: Object.fromEntries((['base', 'move', 'physical', 'mental'] as const).flatMap(key => typeof unit.weakenUntil?.[key] === 'number' ? [[key, unit.weakenUntil[key]]] : [])) } : {}),
      ...publicMovementTimers(unit.printed),
    })),
    pending: pending ? pending.kind === 'insight' ? { kind: pending.kind } : pending.kind === 'recover'
      ? { kind: pending.kind, cards: pending.cards.map(knownCard) }
      : pending.kind === 'reincarnate'
      ? { kind: pending.kind, card: knownCard(pending.card) }
      : { kind: pending.kind, target: pending.target, ...(pending.kind === 'opportunity' ? { cell: pending.cell } : {}) }
      : undefined,
    ...(game.chain && pending?.kind === 'chain' ? { chain: { repeats: game.chain.repeats, ...(game.chain.nextRoll === undefined ? {} : { nextRoll: game.chain.nextRoll }) } } : {}),
  };
}
