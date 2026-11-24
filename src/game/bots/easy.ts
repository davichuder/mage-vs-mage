import type { BotStrategy } from './types.ts';
import type { Action } from '../engine.ts';

export const chooseEasyAction: BotStrategy = ({ phase, reacting, actions }, rng) => {
  if (reacting || !['deploy', 'combat'].includes(phase)) {
    return actions.length ? actions[Math.floor(rng() * actions.length)] : undefined;
  }
  const groups = new Map<string, Action[]>();
  for (const action of actions) {
    const key = action.type === 'end' ? 'end' : phase === 'deploy' ? action.card! : JSON.stringify([action.unit, action.target]);
    groups.set(key, [...(groups.get(key) ?? []), action]);
  }
  const buckets = [...groups.values()];
  if (!buckets.length) return undefined;
  const selected = buckets[Math.floor(rng() * buckets.length)];
  return selected.length === 1 ? selected[0] : selected[Math.floor(rng() * selected.length)];
};
