import { PLAYABLE_CARD_BY_ID as CARDS } from '../cards.ts';
import type { CardInstance } from '../cards.ts';
import { attackActions, attackDamage, column, equippedItems, incomingDamage, opportunityAttackers, other, rear, remainingRes, row } from '../engine.ts';
import type { MediumObservation } from './types.ts';
import type { Action, Rng, Unit } from '../engine.ts';

function weighted<T>(items: readonly T[], weight: (item: T) => number, rng: Rng): T {
  const weights = items.map(weight);
  const value = rng();
  if (!Number.isFinite(value) || value < 0 || value >= 1) throw new Error('Invalid random source');
  let cursor = value * weights.reduce((sum, n) => sum + n, 0);
  for (let i = 0; i < items.length; i++) {
    cursor -= weights[i];
    if (cursor < 0) return items[i];
  }
  return items[items.length - 1];
}

function cardValue(instance: CardInstance, view: MediumObservation): number {
  const card = CARDS[instance.id];
  const player = view.players[view.owner];
  if (card.kind === 'creature') return 2 * card.atk! + 0.4 * card.res! + (card.id === 'C03' ? 1 : 0) - 0.3 * (card.matter + card.focus);
  if (card.id === 'C04' || card.id === 'M03') {
    const bar = card.id === 'C04' ? player.health : player.sanity;
    return Math.min(3, 20 - bar) * (bar <= 5 ? 2 : 1.2) - 1;
  }
  if (card.id === 'M04') return Math.max(0, ...player.grave.filter(c => CARDS[c.id].family === 'mind' && CARDS[c.id].kind === 'creature').map(c => cardValue(c, view))) * 0.7 - 1;
  if (card.id === 'S03') return (player.health === player.sanity ? 2 * Math.min(2, 20 - player.health) : Math.min(4, 20 - Math.min(player.health, player.sanity))) * 1.2 - 1;
  if (card.spellEffect === 'draw') return Math.min(2, player.deckCount) * 2 - 1;
  if (card.spellEffect === 'draw-grave') return Math.min(2, player.grave.length) * 2 - 1;
  if (card.spellEffect === 'steal') return view.players[other(view.owner)].handCount ? 2 : -1;
  if (card.opponentLoss) return card.opponentLoss.reduce((sum, [stat, amount]) => sum + Math.min(amount, view.players[other(view.owner)][stat]), 0);
  if (card.spellEffect === 'damage-unit') return view.units.some(unit => unit.owner !== view.owner) ? 2 : -1;
  if (card.spellEffect === 'relay' || card.spellEffect === 'bounce-enemy' || card.spellEffect === 'bounce-ally' || card.spellEffect === 'swap-control') return 2;
  if (card.weaken || card.spellEffect === 'fracture' || card.spellEffect === 'ward' || card.spellEffect === 'mirror' || card.spellEffect === 'lower-res' || card.spellEffect === 'raise-res') return 2;
  if (card.recallKind) return player.grave.some(c => CARDS[c.id].kind === card.recallKind) ? 2 : -1;
  if (card.pact) return view.hand.some(gift => gift.uid !== instance.uid && CARDS[gift.id].kind === card.pact!.gift) ? 1 : 0;
  if (card.id === 'H03') return view.units.some(unit => unit.owner !== view.owner && [1, 2].includes(row(unit.cell))) ? 4 : -1;
  return view.units.some(unit => unit.owner === view.owner && !equippedItems(unit).some(item => CARDS[item.id].family === card.family)) ? 1.5 : -1;
}

function attackValue(action: Action, view: MediumObservation, units = view.units): number {
  const attacker = units.find(unit => unit.card.uid === action.unit)!;
  const target = units.find(unit => unit.card.uid === action.target);
  const enemy = view.players[other(attacker.owner)];
  if (attacker.weakenUntil || attacker.mirrorAttack || target?.fractured || target?.warded || [...equippedItems(attacker), ...(target ? equippedItems(target) : [])].some(item => item.id.startsWith('E'))) {
    const normal = attackDamage(attacker, target, action.attackType!, false);
    const critical = attackDamage(attacker, target, action.attackType!, true);
    const value = (hit: typeof normal) => target ? Math.min(remainingRes(target), incomingDamage(target, hit.physical + hit.mental)) : Math.min(enemy.health, hit.physical) + Math.min(enemy.sanity, hit.mental);
    const veil = target && !equippedItems(attacker).some(item => item.id === 'E13') && equippedItems(target).some(item => item.id === 'E23') && !target.evadeUsed;
    const hiisi = target && !equippedItems(attacker).some(item => item.id === 'E13') && equippedItems(target).some(item => item.id === 'E30') && (target.evadeAttempts ?? 0) < 4;
    return (veil ? 0 : (5 * value(normal) * (hiisi ? 0.5 : 1) + value(critical)) / 6) + (target ? equippedItems(target).length : 0);
  }
  const bar = target ? remainingRes(target) : action.attackType === 'physical' ? enemy.health : enemy.sanity;
  const atk = CARDS[attacker.card.id].atk!;
  const critical = action.attackType === 'physical' ? 2 : 0;
  const damage = (5 * Math.min(bar, atk) + Math.min(bar, atk + critical)) / 6;
  const kill = atk >= bar ? 1 : atk + critical >= bar ? 1 / 6 : 0;
  if (target) return damage + kill * (2 + CARDS[target.card.id].atk! * 0.6 + equippedItems(target).length);
  return damage * 1.5 + kill * 12 + 3 / Math.max(1, bar) + (action.attackType === 'mental' && enemy.handCount ? 0.5 : 0);
}

function bestAttack(unit: Unit, view: MediumObservation, units = view.units): number {
  return Math.max(0, ...attackActions({ units }, unit).map(action => attackValue(action, view, units)));
}

function danger(unit: Unit, units: Unit[]): number {
  return units.filter(enemy => enemy.owner !== unit.owner && enemy.stunUntil === undefined).reduce((total, enemy) => {
    const attacks = attackActions({ units }, enemy).filter(action => action.target === unit.card.uid);
    return total + (attacks.length ? CARDS[enemy.card.id].atk! + (attacks.some(action => action.attackType === 'physical') ? 1 / 3 : 0) : 0);
  }, 0);
}

function distance(unit: Unit, units: Unit[]): number {
  const enemies = units.filter(enemy => enemy.owner !== unit.owner);
  if (!enemies.length) return Math.abs(row(unit.cell) - rear(other(unit.owner)));
  return Math.min(...enemies.map(enemy => Math.abs(column(unit.cell) - column(enemy.cell)) +
    (CARDS[unit.card.id].attack === 'physical' ? Math.abs(row(unit.cell) - row(enemy.cell)) : 0)));
}

// ponytail: immediate board heuristics only; bounded response search belongs to Hard.
function utility(action: Action, view: MediumObservation): number {
  const player = view.players[view.owner];
  const enemy = view.players[other(view.owner)];
  const unit = view.units.find(piece => piece.card.uid === action.unit);
  const target = view.units.find(piece => piece.card.uid === (action.target ?? view.pending?.target));
  const affordableValue = (matter: number, focus: number) => view.hand.reduce((sum, instance) => {
    const card = CARDS[instance.id];
    const deficit = Math.max(0, card.matter - matter) + Math.max(0, card.focus - focus);
    return sum + Math.max(0, cardValue(instance, view)) / (1 + deficit);
  }, 0);
  if (action.type === 'end') return 0;
  if (action.type === 'finish-chain') return 0;
  if (action.type === 'roll-chain') return 2;
  if (action.type === 'choose-chain') return action.choice === 'E20' ? 1.5 : 2;
  if (action.type === 'recharge') {
    const matter = player.matter + (action.choice === 'matter' ? 2 : action.choice === 'both' ? 1 : 0);
    const focus = player.focus + (action.choice === 'focus' ? 2 : action.choice === 'both' ? 1 : 0);
    return 3 * (affordableValue(matter, focus) - affordableValue(player.matter, player.focus)) +
      0.15 * (Math.min(5, matter) + Math.min(5, focus));
  }
  if (action.type === 'scrap') return 2 * (affordableValue(player.matter + 1, player.focus) - affordableValue(player.matter, player.focus)) + (player.matter < 3 ? 0.5 : -0.8);
  if (action.type === 'play' || action.type === 'discard') {
    const instance = view.hand.find(card => card.uid === action.card)!;
    const card = CARDS[instance.id];
    const value = cardValue(instance, view);
    if (action.type === 'discard') return 4 - value + 0.5 * (Math.max(0, card.matter - player.matter) + Math.max(0, card.focus - player.focus));
    if (card.kind === 'creature') {
      const piece: Unit = { card: instance, owner: view.owner, cell: action.cell!, bornOn: player.turns, damage: 0, resPenalty: 0, moved: false, attacked: false };
      const units = [...view.units, piece];
      return value + (card.id === 'C03' ? 0.8 : 0.3) * bestAttack(piece, view, units) - 0.5 * danger(piece, units);
    }
    if (card.id === 'H03') return value + (remainingRes(target!) <= 2 ? 4 : 1) + (enemy.sanity <= 2 ? 15 : 0);
    if (card.id === 'M04') return cardValue(player.grave.find(card => card.uid === action.target)!, view) * 0.7 - 0.5;
    if (card.recallKind) {
      const recalled = player.grave.find(item => item.uid === action.target)!;
      return CARDS[recalled.id].recallKind ? 1 : cardValue(recalled, view) * 0.7 - 0.5;
    }
    if (card.pact) {
      const gift = view.hand.find(c => c.uid === action.target)!;
      const reward = card.pact.rewards[action.choice === '1' ? 1 : 0].reduce((sum, [key, amount]) =>
        sum + (key === 'health' || key === 'sanity' ? Math.min(20 - player[key], amount) * (player[key] <= 5 ? 3 : 1.2) : amount * (player[key] < 4 ? 1.25 : 0.25)), 0);
      return reward - 0.45 * Math.max(0, cardValue(gift, view));
    }
    if (card.kind === 'equipment') {
      const equipped = target!.equipment ? { ...target!, extraEquipment: [...(target!.extraEquipment ?? []), instance] } : { ...target!, equipment: instance };
      const units = view.units.map(piece => piece === target ? equipped : piece);
      return 0.5 + Math.max(0, bestAttack(equipped, view, units) - bestAttack(target!, view)) * (target!.attacked ? 0.4 : 1);
    }
    return value;
  }
  if (action.type === 'attack') return attackValue(action, view);
  if (action.type === 'move') {
    const bleeding = unit!.bleedOn === player.turns ? 1 : 0;
    if (remainingRes(unit!) <= bleeding) return -20;
    const moved = { ...unit!, cell: action.cell!, damage: unit!.damage + bleeding };
    const units = view.units.map(piece => piece === unit ? moved : piece);
    const opportunity = opportunityAttackers(view, unit!).length ? 2 / 3 : 0;
    const mageThreat = (board: Unit[]) => board.filter(piece => piece.owner !== view.owner && piece.stunUntil === undefined)
      .reduce((sum, piece) => sum + Math.max(0, ...attackActions({ units: board }, piece).filter(a => a.target === `mage-${view.owner}`).map(a => attackValue(a, view, board))), 0);
    return -0.5 + 0.4 * (distance(unit!, view.units) - distance(moved, units)) +
      (unit!.attacked ? 0 : bestAttack(moved, view, units) - bestAttack(unit!, view)) -
      0.8 * (danger(moved, units) - danger(unit!, view.units)) - bleeding -
      opportunity * (remainingRes(unit!) <= 1 + bleeding ? 8 : 1) - (mageThreat(units) - mageThreat(view.units));
  }
  if (action.type === 'effect') {
    if (action.effect === 'rend') return remainingRes(target!) <= 1 ? 8 : 2;
    if (action.effect === 'bleed') return target!.bleedOn === view.players[target!.owner].turns + 1 ? -0.5 : 1;
    if (action.effect === 'vertigo') return target!.stunUntil === view.players[target!.owner].turns + 1 ? -0.5 : 1 + CARDS[target!.card.id].atk! * 1.5;
    if (action.effect === 'push') {
      const pushed = { ...target!, cell: target!.cell + (target!.owner === 0 ? -6 : 6) };
      return 0.2 + bestAttack(target!, view) - bestAttack(pushed, view, view.units.map(piece => piece === target ? pushed : piece));
    }
    if (action.effect === 'delirium') return enemy.delirium === 2 ? -0.5 : enemy.sanity <= 4 ? 8 : 3;
    return 1 + Math.min(enemy.handCount, 3) * 0.4;
  }
  if (action.type === 'recover') return cardValue(view.pending!.cards!.find(card => card.uid === action.card)!, view);
  if (action.type === 'reincarnate') return action.choice === 'no' ? 0 :
    Math.max(1, cardValue(view.pending!.card!, view)) - (player.matter <= 1 || player.focus <= 1 ? 1.5 : 0) + (player.deckCount === 0 ? 3 : 0);
  // Every legal opportunity defender deals the same fixed 1 damage on 3–6.
  return 0;
}

export function chooseMediumAction(observation: MediumObservation, rng: Rng, revealedChain = true): Action | undefined {
  const groups = new Map<string, { action: Action; weight: number }[]>();
  for (const action of observation.actions) {
    const key = action.type === 'play' ? `play:${action.card}` : action.type === 'attack' ? `attack:${action.unit}:${action.target}` :
      action.type === 'move' ? `move:${action.unit}` : JSON.stringify(action);
    const item = { action, weight: Math.max(0.1, 1 + utility(action, observation)) };
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  const buckets = [...groups.values()];
  if (!buckets.length) return undefined;
  let sample = 0;
  let bucket = weighted(buckets, items => Math.max(...items.map(item => item.weight)), () => (sample = rng()));
  const attacks = buckets.filter(items => items[0].action.type === 'attack');
  const attacker = observation.units.find(unit => unit.card.uid === attacks[0]?.[0].action.unit);
  const targets = attacks.map(items => observation.units.find(unit => unit.card.uid === items[0].action.target));
  const firstAttack = buckets.indexOf(attacks[0]);
  const weight = (items: typeof bucket) => Math.max(...items.map(item => item.weight));
  // Only compare single-channel direct hits where the active chain and resolved loss are unambiguous.
  if (revealedChain && bucket[0].action.type === 'attack' && observation.pending?.kind === 'chain' && observation.chain?.nextRoll === 6 &&
      attacks.length > 1 && attacker && equippedItems(attacker).length === 1 && equippedItems(attacker)[0].id === 'E20' &&
      attacks.every((items, i) => buckets[firstAttack + i] === items && items.length === 1 &&
        items[0].action.unit === attacker.card.uid && items[0].action.attackType === attacks[0][0].action.attackType &&
        targets[i] && !targets[i]!.printed && equippedItems(targets[i]!).every(item => item.id === 'E01' || item.id === 'E30'))) {
    const scores = attacks.map((items, i) => {
      const action = items[0].action;
      const target = targets[i]!;
      const repeat = action.target === observation.pending!.target;
      const hit = attackDamage(attacker, target, action.attackType!, !repeat, repeat ? observation.chain!.repeats + 1 : 0);
      return Math.min(remainingRes(target), incomingDamage(target, hit.physical + hit.mental));
    });
    if (Math.max(...scores) > Math.min(...scores)) {
      const attackWeight = attacks.reduce((sum, items) => sum + weight(items), 0);
      const totalWeight = buckets.reduce((sum, items) => sum + weight(items), 0);
      const prefixWeight = buckets.slice(0, firstAttack).reduce((sum, items) => sum + weight(items), 0);
      attacks.forEach((items, i) => { items[0].weight *= 1 + scores[i]; });
      bucket = weighted(attacks, weight, () => Math.min(Math.max((sample * totalWeight - prefixWeight) / attackWeight, 0), 1 - Number.EPSILON));
    }
  }
  return bucket.length === 1 ? bucket[0].action : weighted(bucket, item => item.weight, rng).action;
}

export { utility as mediumUtility };
