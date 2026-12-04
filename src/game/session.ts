import { decisionOwner, legalActions } from './engine.ts';
import type { Game, Owner, Rng, Action } from './engine.ts';
import { chooseBotAction } from './bots.ts';

export function chooseRandomAction(game: Game, rng: Rng = Math.random): Action | undefined {
  return chooseBotAction(game, 'easy', rng);
}

export function automaticAction(game: Game): Action | undefined {
  const actions = legalActions(game);
  if (game.pending?.kind === 'opportunity' && actions.length === 1) return actions[0];
  if (!game.pending && game.phase !== 'end-turn' && actions.length === 1 && actions[0].type === 'end') return actions[0];
  return undefined;
}

export function privateHandOwner(game: Game, viewer: Owner | undefined): Owner | undefined {
  if (game.mode === 'bot') return viewer === 0 ? 0 : undefined;
  return viewer === decisionOwner(game) ? viewer : undefined;
}

export function privateInsight(game: Game, viewer: Owner | undefined) {
  const pending = game.pending;
  return pending?.kind === 'insight' && privateHandOwner(game, viewer) === pending.owner ? pending : undefined;
}

export function nextViewer(game: Game, viewer: Owner | undefined): Owner | undefined {
  if (game.mode === 'bot') return 0;
  return viewer === decisionOwner(game) ? viewer : undefined;
}
