import { applyAction, decisionOwner } from './engine.ts';
import type { Action, Game, Owner, Rng } from './engine.ts';
import type { BotDifficulty } from './bots.ts';
import { privateHandOwner } from './session.ts';
import { trackTransition } from './statistics.ts';
import type { MatchStats } from './statistics.ts';

export function botBusyInstruction(spectator: boolean): string {
  return `${spectator ? 'El bot elige' : 'Elige'} entre las opciones legales disponibles. Puedes consultar el mazo o el reglamento mientras esperas.`;
}

export function fallbackMessages(spectator: boolean): { message: string; fallbackNotice: string } {
  return spectator
    ? { message: '', fallbackNotice: 'Al menos una decisión de Muy difícil utilizó Difícil por un error o tiempo de espera.' }
    : { message: 'No se pudo completar esta decisión de Muy difícil; se utilizó Difícil para esta jugada.', fallbackNotice: '' };
}

export function botForDecision(game: Game, bots: readonly [BotDifficulty, BotDifficulty], spectator: boolean): BotDifficulty | undefined {
  const owner = decisionOwner(game);
  return spectator || (game.mode === 'bot' && owner === 1) ? bots[owner] : undefined;
}

export function visibleHand(game: Game, viewer: Owner | undefined, spectator: boolean): Owner | undefined {
  return spectator ? undefined : privateHandOwner(game, viewer);
}

export function mayAdvance(spectator: boolean, paused: boolean, step: boolean): boolean {
  return !spectator || !paused || step;
}

export function commitTransition(game: Game, action: Action, stats: MatchStats, rng: Rng = Math.random): Game {
  const next = applyAction(game, action, rng);
  if (!(game.phase === 'discard' && !game.pending && action.type === 'end')) {
    trackTransition(stats, game, next, action);
  }
  return next;
}
