import { PLAYABLE_CARD_BY_ID as CARDS } from '../cards.ts';
import { applyAction, decisionOwner, equippedItems, legalActions, maneuverTeleporters, opportunityAttackers, other, remainingRes } from '../engine.ts';
import type { Action, Game, Owner, Rng } from '../engine.ts';
import { mediumUtility } from './medium.ts';
import type { MediumObservation } from './types.ts';

function pick<T>(items: T[], rng: Rng): T {
  const value = rng();
  if (!Number.isFinite(value) || value < 0 || value >= 1) throw new Error('Invalid random source');
  return items[Math.floor(value * items.length)];
}

function model(view: MediumObservation): Game {
  // Unknown cards are absent, not guessed. Never advance this scratch model to a draw.
  const players = view.players.map((player, owner) => ({
      name: '', health: player.health, sanity: player.sanity, matter: player.matter,
      focus: player.focus, turns: player.turns, delirium: player.delirium,
      hand: owner === view.owner ? view.hand : [], grave: player.grave,
      deck: [], exile: [], scrapped: true,
  }));
  return structuredClone<Game>({
    mode: 'bot', active: view.owner, phase: view.phase, turn: 0, units: view.units,
    log: [], reincarnations: [], players: [players[0], players[1]],
  });
}

function viewOf(game: Game, base: MediumObservation): MediumObservation {
  const owner = decisionOwner(game);
  return {
    ...base, owner, phase: game.phase, reacting: !!game.pending, pending: game.pending,
    ...(game.pending?.kind === 'chain' && game.chain ? { chain: { repeats: game.chain.repeats, ...(game.chain.nextRoll === undefined ? {} : { nextRoll: game.chain.nextRoll }) } } : {}),
    actions: legalActions(game), units: game.units, hand: game.players[owner].hand,
    players: game.players.map((player, index) => ({
      ...base.players[index], health: player.health, sanity: player.sanity,
      matter: player.matter, focus: player.focus, turns: player.turns,
      delirium: player.delirium, grave: player.grave,
      handCount: index === base.owner ? player.hand.length : base.players[index].handCount,
    })) as MediumObservation['players'],
  };
}

function ranked(actions: readonly Action[], view: MediumObservation, count: number): Action[] {
  return actions.map(action => ({ action, score: mediumUtility(action, view) }))
    .sort((a, b) => b.score - a.score).slice(0, count).map(item => item.action);
}

function project(game: Game, action: Action, face: number, base: MediumObservation): Game {
  const rng = () => (face - 0.5) / 6;
  const instance = action.type === 'play' ? game.players[game.active].hand.find(card => card.uid === action.card) : undefined;
  const card = instance && CARDS[instance.id];
  const recast = action.recast && game.players[game.active].grave.find(item => item.uid === action.recast);
  const effect = recast ? CARDS[recast.id].spellEffect : card?.spellEffect;
  if (instance && card && (effect === 'draw' || effect === 'steal' || effect === 'reorder-deck' || effect === 'peek-hand' || effect === 'peek-mixed')) {
    // Unknown cards cannot be projected; pay the public cost without guessing identities.
    const next = structuredClone(game);
    const player = next.players[next.active];
    player.hand = player.hand.filter(item => item.uid !== instance.uid);
    if (recast) {
      player.grave = player.grave.filter(item => item.uid !== recast.uid);
      player.grave.push(recast);
    }
    player.grave.push(instance);
    player.matter -= card.matter; player.focus -= card.focus;
    return next;
  }
  let next = applyAction(game, action, rng);
  while (next.pending) {
    const actions = legalActions(next);
    // Reincarnation is outside this board-only horizon; no unknown insertion is simulated.
    const choice = next.pending.kind === 'reincarnate' ? actions[0] : ranked(actions, viewOf(next, base), 1)[0];
    next = applyAction(next, choice, rng);
  }
  return next;
}

function expected(game: Game, action: Action, base: MediumObservation, value: (next: Game) => number): number {
  if (action.type === 'end' && game.phase === 'deploy' && maneuverTeleporters(game).length) {
    // ponytail: reuse one sampled face if multiple bearers roll; independent branches would grow exponentially.
    return (value(project(game, action, 1, base)) + value(project(game, action, 4, base))) / 2;
  }
  const rolls = action.type === 'attack' || (action.type === 'move' &&
    opportunityAttackers(game, game.units.find(unit => unit.card.uid === action.unit)!).length > 0);
  // Exact public D6 categories: 1–2, 3–5, 6. These are possibilities, not future RNG reads.
  return rolls ? [[1, 2 / 6], [3, 3 / 6], [6, 1 / 6]].reduce((sum, [face, probability]) =>
    sum + probability * value(project(game, action, face, base)), 0) : value(project(game, action, 1, base));
}

function boardValue(game: Game, owner: Owner): number {
  if (game.winner !== undefined) return game.winner === owner ? 1000 : -1000;
  const bars = game.players.reduce((sum, player, index) => sum + (index === owner ? 1 : -1) *
    (player.health + player.sanity), 0);
  return bars + game.units.reduce((sum, unit) => sum + (unit.owner === owner ? 1 : -1) *
    (2 * CARDS[unit.card.id].atk! + 0.4 * remainingRes(unit) + equippedItems(unit).length - (unit.stunUntil !== undefined ? 1 : 0)), 0);
}

function responseValue(game: Game, base: MediumObservation): number {
  const value = boardValue(game, base.owner);
  if (game.phase === 'finished') return value;
  const reply = structuredClone(game);
  reply.active = other(base.owner); reply.phase = 'combat';
  reply.players[reply.active].turns++;
  for (const unit of reply.units) { delete unit.evadeAttempts; if (unit.owner === reply.active) unit.attacked = false; }
  const attacks = ranked(legalActions(reply).filter(action => action.type === 'attack'), viewOf(reply, base), 2);
  return Math.min(value, ...attacks.map(action => expected(reply, action, base, next => boardValue(next, base.owner))));
}

function continuationValue(game: Game, base: MediumObservation): number {
  const value = responseValue(game, base);
  if (game.phase === 'finished') return value;
  const combat = { ...game, phase: 'combat' as const };
  const attacks = ranked(legalActions(combat).filter(action => action.type === 'attack'), viewOf(combat, base), 2);
  return Math.max(value, ...attacks.map(action => expected(combat, action, base, next => responseValue(next, base))));
}

export function chooseHardAction(view: MediumObservation, rng: Rng): Action | undefined {
  if (!view.actions.length) return undefined;
  const tactical = !view.reacting && ['deploy', 'move', 'combat'].includes(view.phase);
  // ponytail: 24 candidates plus pass, two follow-up candidates and two stationary replies; full-turn search needs a separate budget.
  const candidates = tactical ? ranked(view.actions.filter(action => action.type !== 'end'), view, 24)
    .concat(view.actions.filter(action => action.type === 'end')) : [...view.actions];
  const initial = tactical ? model(view) : undefined;
  const scores = candidates.map(action => {
    let score = mediumUtility(action, view);
    if (initial) {
      const passedCombat = action.type === 'end' && view.phase === 'combat';
      // Ending Combat must not draw an unknown card or trigger a synthetic fatigue result.
      const planned = passedCombat ? responseValue(initial, view) :
        expected(initial, action, view, next => continuationValue(next, view));
      score = 0.25 * score + planned - boardValue(initial, view.owner);
    }
    return { action, score };
  });
  const best = Math.max(...scores.map(item => item.score));
  const groups = new Map<string, Action[]>();
  for (const { action, score } of scores) {
    if (score < best - 0.5) continue;
    const key = action.type === 'play' ? `play:${action.card}` : action.type === 'move' ? `move:${action.unit}` :
      action.type === 'attack' ? `attack:${action.unit}:${action.target}` : JSON.stringify(action);
    groups.set(key, [...(groups.get(key) ?? []), action]);
  }
  const group = pick([...groups.values()], rng);
  return group.length === 1 ? group[0] : pick(group, rng);
}

export { model as hardModel, viewOf as hardViewOf, expected as hardExpected, boardValue as hardBoardValue };
