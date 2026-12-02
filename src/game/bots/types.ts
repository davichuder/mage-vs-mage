import type { Action, Owner, Pending, Phase, Rng, Unit } from '../engine.ts';
import type { CardInstance } from '../cards.ts';

// Extend this whitelist only with information available to the deciding player.
// Easy needs no card identities beyond those in its own legal choices.
export interface BotObservation {
  readonly phase: Phase;
  readonly reacting: boolean;
  readonly actions: readonly Action[];
}

export type BotStrategy = (observation: BotObservation, rng: Rng) => Action | undefined;

export interface PublicBotPlayer {
  health: number;
  sanity: number;
  matter: number;
  focus: number;
  turns: number;
  delirium: number;
  handCount: number;
  deckCount: number;
  grave: CardInstance[];
}

export interface MediumObservation extends BotObservation {
  readonly owner: Owner;
  readonly hand: CardInstance[];
  readonly players: [PublicBotPlayer, PublicBotPlayer];
  readonly units: Unit[];
  readonly pending?: { kind: Pending['kind']; target?: string; cell?: number; card?: CardInstance; cards?: CardInstance[] };
  readonly chain?: { repeats: number; nextRoll?: number };
}
