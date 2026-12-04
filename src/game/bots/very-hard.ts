import { applyAction, legalActions, other } from '../engine.ts';
import type { Action, Game, Rng } from '../engine.ts';
import { chooseHardAction, hardBoardValue, hardExpected, hardModel, hardViewOf } from './hard.ts';
import { mediumUtility } from './medium.ts';
import type { MediumObservation } from './types.ts';

const ROOTS = 32;
const NODES = 96;
const WIDTH = 3;
const OWN_ACTIONS = 3;
const PHASES = 5;

function rank(actions: Action[], game: Game, base: MediumObservation): Action[] {
  const view = hardViewOf(game, base);
  return actions.map(action => ({ action, score: mediumUtility(action, view) }))
    .sort((a, b) => b.score - a.score).map(item => item.action);
}

function pick<T>(items: T[], rng: Rng): T {
  const value = rng();
  if (!Number.isFinite(value) || value < 0 || value >= 1) throw new Error('Invalid random source');
  return items[Math.floor(value * items.length)];
}

export function chooseVeryHardAction(view: MediumObservation, rng: Rng): Action | undefined {
  if (!view.actions.length) return undefined;
  if (!view.reacting && view.phase === 'discard' && view.actions.length === 1 && view.actions[0].type === 'end') return view.actions[0];
  if (!view.reacting && view.phase === 'end-turn') return chooseHardAction({ ...view, phase: 'discard' }, rng);
  if (view.reacting || view.phase === 'discard') return chooseHardAction(view, rng);
  const initial = hardModel(view);
  initial.players[view.owner].scrapped = view.phase === 'recharge' ? false :
    view.phase === 'scrap' ? !view.actions.some(action => action.type === 'scrap') : true;
  const candidates = rank(view.actions.filter(action => action.type !== 'end'), initial, view).slice(0, ROOTS)
    .concat(view.actions.filter(action => action.type === 'end'));

  function response(game: Game, budget: { left: number }): number {
    const baseline = hardBoardValue(game, view.owner);
    if (game.phase === 'finished' || budget.left <= 0) return baseline;
    const reply = structuredClone(game);
    reply.active = other(view.owner); reply.phase = 'move'; reply.players[reply.active].turns++;
    for (const unit of reply.units) {
      unit.moved = false; unit.attacked = false; delete unit.evadeAttempts;
      // ponytail: synthetic opponents use normal movement rather than branching on future Teleporter rolls.
      delete unit.astralReady;
    }
    const moves = rank(legalActions(reply).filter(action => action.type === 'move'), reply, view).slice(0, WIDTH);
    const combat = (position: Game): number => {
      if (position.phase === 'finished' || budget.left-- <= 0) return hardBoardValue(position, view.owner);
      const next = { ...position, phase: 'combat' as const };
      const attacks = rank(legalActions(next).filter(action => action.type === 'attack'), next, view).slice(0, WIDTH);
      return Math.min(hardBoardValue(next, view.owner), ...attacks.map(action => {
        if (budget.left-- <= 0) return hardBoardValue(next, view.owner);
        return hardExpected(next, action, view, outcome => hardBoardValue(outcome, view.owner));
      }));
    };
    let worst = combat(reply);
    for (const action of moves) {
      if (budget.left-- <= 0) break;
      worst = Math.min(worst, hardExpected(reply, action, view, combat));
    }
    return Math.min(baseline, worst);
  }

  function own(game: Game, remaining: number, phases: number, budget: { left: number }): number {
    if (budget.left-- <= 0 || game.phase === 'finished') return hardBoardValue(game, view.owner);
    if (remaining <= 0 || phases <= 0 || game.phase === 'discard') return response(game, budget);
    const actions = legalActions(game);
    const options = actions.filter(action => action.type === 'end')
      .concat(rank(actions.filter(action => action.type !== 'end'), game, view).slice(0, WIDTH));
    let best = -Infinity;
    for (const action of options) {
      if (budget.left <= 0) break;
      const next = hardExpected(game, action, view, outcome => own(outcome,
        remaining - (action.type === 'end' ? 0 : 1), phases - (action.type === 'end' ? 1 : 0), budget));
      best = Math.max(best, next);
    }
    return best === -Infinity ? hardBoardValue(game, view.owner) : best;
  }

  // ponytail: bounded per-root search; broaden only after profiling real positions.
  const scores = candidates.map(action => {
    const budget = { left: NODES };
    const planned = hardExpected(initial, action, view, next => own(next,
      OWN_ACTIONS - (action.type === 'end' ? 0 : 1), PHASES - (action.type === 'end' ? 1 : 0), budget));
    return { action, score: planned >= 999 ? planned - (action.type === 'end' ? 0 : 1) :
      planned + 0.25 * mediumUtility(action, view) };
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
