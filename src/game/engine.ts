import { LIVE_CARDS, PLAYABLE_CARD_BY_ID as CARDS, makeDeck } from './cards.ts';
import type { AttackType, CardDefinition, CardId, CardInstance } from './cards.ts';
import { effectNames } from './attack-effects.ts';

export type Owner = 0 | 1;
export type Phase = 'recharge' | 'scrap' | 'deploy' | 'move' | 'combat' | 'discard' | 'end-turn' | 'finished';
export type Rng = () => number;
export interface MatchObserver {
  mageDamage(owner: Owner, turn: number): void;
  turnEnd(owner: Owner, creatures: number): void;
}
export type Effect = NonNullable<import('./cards.ts').CardDefinition['attackEffect']>;
type ChainGear = 'E05' | 'E20' | 'E35';
const CHAIN_GEAR: ChainGear[] = ['E05', 'E20', 'E35'];

export interface Player {
  name: string;
  health: number;
  sanity: number;
  matter: number;
  focus: number;
  turns: number;
  delirium: number;
  scrapped: boolean;
  deck: CardInstance[];
  hand: CardInstance[];
  grave: CardInstance[];
  exile: CardInstance[];
}

export interface Unit {
  card: CardInstance;
  owner: Owner;
  cell: number;
  bornOn: number;
  damage: number;
  resPenalty: number;
  moved: boolean;
  attacked: boolean;
  stunUntil?: number;
  bleedOn?: number;
  equipment?: CardInstance;
  extraEquipment?: CardInstance[];
  tarascaRes?: number;
  resBonus?: number;
  mirrorAttack?: true;
  astralReady?: boolean;
  evadeUsed?: boolean;
  evadeAttempts?: number;
  statusShieldUsed?: boolean;
  weakenUntil?: Partial<Record<NonNullable<CardDefinition['weaken']>, number>>;
  fractured?: true;
  warded?: true;
  printed?: Partial<Record<Effect | 'doomed', number>>;
}

export type Pending =
  | { kind: 'insight'; owner: Owner; hand: CardInstance[]; deck: CardInstance[]; reorder: boolean }
  | { kind: 'opportunity'; owner: Owner; target: string; cell: number }
  | { kind: 'effect'; owner: Owner; target: string; attackType: AttackType; printedEffect?: Effect; attacker?: string }
  | { kind: 'recover'; owner: Owner; cards: CardInstance[] }
  | { kind: 'chain'; owner: Owner; target: string }
  | { kind: 'reincarnate'; owner: Owner; card: CardInstance };

export interface Roll { label: string; values: number[]; owners?: Owner[] }

export interface Game {
  mode: 'hotseat' | 'bot';
  players: [Player, Player];
  units: Unit[];
  active: Owner;
  turn: number;
  phase: Phase;
  log: { text: string; die?: number; effectPrevented?: boolean }[];
  pending?: Pending;
  reincarnations: { owner: Owner; card: CardInstance }[];
  recoveries?: { owner: Owner; cards: CardInstance[] }[];
  chain?: { unit: string; target: string; firstRoll: number; repeats: number; visited: string[]; gear?: ChainGear; nextRoll?: number };
  winner?: Owner;
  lastRoll?: Roll;
  rolls?: Roll[];
}

export interface Action {
  type: 'recharge' | 'end' | 'play' | 'scrap' | 'move' | 'attack' | 'effect' | 'opportunity' | 'reincarnate' | 'recover' | 'discard' | 'resolve-insight' | 'choose-chain' | 'roll-chain' | 'finish-chain';
  choice?: string;
  card?: string;
  unit?: string;
  target?: string;
  item?: string;
  recast?: string;
  cell?: number;
  source?: number;
  path?: number[];
  attackType?: AttackType;
  effect?: Effect;
}

export const other = (owner: Owner): Owner => owner === 0 ? 1 : 0;
export const row = (cell: number) => Math.floor(cell / 6);
export const column = (cell: number) => cell % 6;
export const front = (owner: Owner) => owner === 0 ? 1 : 2;
export const rear = (owner: Owner) => owner === 0 ? 0 : 3;
export const coordinate = (cell: number) => `${'ABCDEF'[column(cell)]}${row(cell) + 1}`;
export const remainingRes = (unit: Unit) => CARDS[unit.card.id].res! + (unit.tarascaRes ?? 0) + (unit.resBonus ?? 0) + (hasEquipment(unit, 'E09') ? 2 : 0) - unit.resPenalty - unit.damage;
export const decisionOwner = (game: Game): Owner => game.pending?.owner ?? game.active;
export const unitById = (game: Game, id?: string) => game.units.find(unit => unit.card.uid === id);
export const equippedItems = (unit: Unit): CardInstance[] => [...(unit.equipment ? [unit.equipment] : []), ...(unit.extraEquipment ?? [])];
const canEquip = (unit: Unit, card: CardDefinition, replacing?: string) => !equippedItems(unit).some(item => item.uid !== replacing && CARDS[item.id].family === card.family);
function equip(unit: Unit, item: CardInstance): void {
  if (unit.equipment) (unit.extraEquipment ??= []).push(item);
  else unit.equipment = item;
  if (item.id === 'E23') delete unit.evadeUsed;
  if (item.id === 'E30') delete unit.evadeAttempts;
  if (item.id === 'E07') delete unit.statusShieldUsed;
}
function unequip(unit: Unit, item: CardInstance): void {
  const remaining = equippedItems(unit).filter(gear => gear.uid !== item.uid);
  unit.equipment = remaining.shift();
  if (remaining.length) unit.extraEquipment = remaining; else delete unit.extraEquipment;
  if (item.id === 'E07') delete unit.statusShieldUsed;
  if (item.id === 'E23') delete unit.evadeUsed;
  if (item.id === 'E29') delete unit.tarascaRes;
  if (item.id === 'E30') delete unit.evadeAttempts;
  if (item.id === 'E15') delete unit.astralReady;
}
const hasEquipment = (unit: Unit, id: CardId) => equippedItems(unit).some(item => item.id === id);
const attackTypes = (unit: Unit): AttackType[] => {
  const physical = hasEquipment(unit, 'C07'), mental = hasEquipment(unit, 'M07');
  return hasEquipment(unit, 'H02') || (physical && mental) ? ['physical', 'mental'] : [physical ? 'physical' : mental ? 'mental' : CARDS[unit.card.id].attack!];
};
export const actionKey = (action: Action) => JSON.stringify(Object.fromEntries(Object.entries(action).sort(([a], [b]) => a.localeCompare(b))));

function randomIndex(length: number, rng: Rng): number {
  const value = rng();
  if (!Number.isFinite(value) || value < 0 || value >= 1) throw new Error('Invalid random source');
  return Math.floor(value * length);
}

function recordRoll(game: Game, label: string, values: number[], owners: Owner[]): void {
  game.lastRoll = { label, values, owners };
  (game.rolls ??= []).push(game.lastRoll);
}

function die(game: Game, label: string, rng: Rng, owner = game.active): number {
  const result = randomIndex(6, rng) + 1;
  recordRoll(game, label, [result], [owner]);
  game.log.push({ text: `${label}: ${result}.`, die: result });
  return result;
}

function pairedRoll(game: Game, label: string, rng: Rng): [number, number] {
  const values: [number, number] = [randomIndex(6, rng) + 1, randomIndex(6, rng) + 1];
  recordRoll(game, label, values, [0, 1]);
  game.log.push({ text: `${label}: ${game.players[0].name} ${values[0]}, ${game.players[1].name} ${values[1]}.` });
  return values;
}

function shuffle<T>(cards: T[], rng: Rng): T[] {
  for (let i = cards.length - 1; i > 0; i--) {
    const j = randomIndex(i + 1, rng);
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  return cards;
}

export function makeUnit(card: CardInstance, owner: Owner, cell: number, bornOn: number): Unit {
  if (CARDS[card.id].kind !== 'creature') throw new Error('Only creatures occupy the board');
  return { card, owner, cell, bornOn, damage: 0, resPenalty: 0, moved: false, attacked: false };
}

function openingResource(hand: readonly CardInstance[], rng: Rng): 'matter' | 'focus' {
  const creatures = hand.map(card => CARDS[card.id]).filter(card => card.kind === 'creature');
  const rank = (matter: number, focus: number) => {
    const payable = [[2, 0], [0, 2], [1, 1]].map(([m, f]) =>
      creatures.filter(card => card.matter <= m + matter && card.focus <= f + focus));
    const designs = new Set(payable.flat());
    return [designs.size, Math.max(...payable.map(cards => cards.length)),
      [...designs].reduce((sum, card) => sum + card.matter + card.focus, 0)];
  };
  const matter = rank(1, 0), focus = rank(0, 1);
  for (const [i, score] of matter.entries()) {
    if (score !== focus[i]) return score > focus[i] ? 'matter' : 'focus';
  }
  return randomIndex(2, rng) === 0 ? 'matter' : 'focus';
}

export function createLiveGame(mode: Game['mode'], rng: Rng = Math.random, playerNames?: [string, string], recipe?: readonly CardId[], openingBonus = false): Game {
  const sharedRecipe = recipe ?? (['equipment', 'spell', 'creature'] as const).flatMap((kind, index) => {
    const selected = shuffle(LIVE_CARDS.filter(card => card.kind === kind), rng).slice(0, [4, 6, 14][index]);
    return selected.flatMap((card, i) => Array<CardId>(i < selected.length / 2 ? 2 : 3).fill(card.id));
  });
  return createGame(mode, rng, playerNames, sharedRecipe, openingBonus);
}

export function createGame(mode: Game['mode'], rng: Rng = Math.random, playerNames?: [string, string], recipe?: readonly CardId[], openingBonus = false): Game {
  const makePlayer = (owner: Owner): Player => {
    const deck = shuffle(makeDeck(owner, recipe), rng);
    return {
      name: playerNames?.[owner]?.trim().slice(0, 30) || (owner === 0 ? 'Mago del Sur' : mode === 'bot' ? 'Bot aleatorio' : 'Mago del Norte'),
      health: 20, sanity: 20, matter: 0, focus: 0, turns: 0, delirium: 0, scrapped: false,
      hand: deck.splice(0, 5), deck, grave: [], exile: [],
    };
  };
  const players: [Player, Player] = [makePlayer(0), makePlayer(1)];
  const game: Game = { mode, players, units: [], active: 0, turn: 0, phase: 'recharge', log: [], reincarnations: [] };
  let first: number, second: number;
  do {
    [first, second] = pairedRoll(game, 'Iniciativa', rng);
    if (first === second) game.log.push({ text: 'Empate de iniciativa: ambos vuelven a tirar.' });
  } while (first === second);
  game.active = first > second ? 0 : 1;
  game.log.push({ text: `${players[game.active].name} comienza: ${Math.max(first, second)} supera a ${Math.min(first, second)}.` });
  if (openingBonus) {
    const responder = players[other(game.active)];
    const resource = openingResource(responder.hand, rng);
    responder[resource]++;
    game.log.push({ text: `${responder.name} recibe +1 de ${resource === 'matter' ? 'Materia' : 'Foco'} por jugar en segundo lugar.` });
  }
  beginTurn(game, rng);
  return game;
}

function enabled(game: { players: readonly { turns: number }[] }, unit: Unit): boolean {
  const oldEnough = unit.card.id === 'C03' || game.players[unit.owner].turns > unit.bornOn;
  return oldEnough && unit.stunUntil === undefined;
}

function neighbors(cell: number): number[] {
  return [cell + 6, cell - 6, cell + 1, cell - 1].filter(next =>
    next >= 0 && next < 24 && Math.abs(row(next) - row(cell)) + Math.abs(column(next) - column(cell)) === 1,
  );
}

function adjacent(a: number, b: number): boolean {
  return neighbors(a).includes(b);
}

function freeCells(game: Game, inRow?: number): number[] {
  return Array.from({ length: 24 }, (_, cell) => cell).filter(cell =>
    (inRow === undefined || row(cell) === inRow) && !game.units.some(unit => unit.cell === cell),
  );
}

const usesAstralMovement = (unit: Unit) => unit.printed?.anchor === undefined &&
  (unit.astralReady === true || CARDS[unit.card.id].mov === 'astral');

export function movementPaths(game: Game, unit: Unit): number[][] {
  const base = CARDS[unit.card.id].mov!;
  if (usesAstralMovement(unit)) {
    const enemy = other(unit.owner);
    const frontEmpty = !game.units.some(piece => row(piece.cell) === front(enemy));
    return freeCells(game).filter(cell =>
      row(cell) === rear(unit.owner) || row(cell) === front(unit.owner) || row(cell) === front(enemy) || (frontEmpty && row(cell) === rear(enemy)),
    ).map(cell => [cell]);
  }
  const limit = Math.max(1, (base === 'astral' ? 1 : base) + Number(unit.printed?.overstimulate !== undefined && !unit.attacked) + (base === 'astral' ? 0 : Number(hasEquipment(unit, 'E01')) + 2 * Number(hasEquipment(unit, 'E27')) - Number(unit.weakenUntil?.move !== undefined)));
  const destinations = new Map<number, number[]>();
  function visit(cell: number, path: number[]) {
    if (path.length >= limit) return;
    for (const next of neighbors(cell)) {
      if (next === unit.cell || path.includes(next)) continue;
      const occupant = game.units.find(piece => piece.cell === next);
      if (occupant && occupant.owner !== unit.owner) continue;
      const nextPath = [...path, next];
      if (!occupant && !destinations.has(next)) destinations.set(next, nextPath);
      visit(next, nextPath);
    }
  }
  visit(unit.cell, []);
  return [...destinations.values()];
}

export function opportunityAttackers(game: Pick<Game, 'units'> & { players: readonly { turns: number }[] }, mover: Unit): Unit[] {
  if (![1, 2].includes(row(mover.cell)) || usesAstralMovement(mover)) return [];
  return game.units.filter(unit => unit.owner !== mover.owner && adjacent(unit.cell, mover.cell) && enabled(game, unit));
}

export function maneuverTeleporters(game: Game): Unit[] {
  return game.units.filter(unit => unit.owner === game.active && hasEquipment(unit, 'E15') &&
    CARDS[unit.card.id].mov !== 'astral' && unit.printed?.anchor === undefined && !unit.moved && enabled(game, unit));
}

const selfEffects: Effect[] = ['overstimulate', 'bloodlust', 'purifying-flame', 'guard', 'scapegoat', 'knights-promise', 'spotlight', 'false-promise'];
const hitProtections = ['guard', 'scapegoat', 'knights-promise', 'spotlight'] as const;

function canApplyStatus(game: Game, target: Unit, effect: 'push' | 'bleed' | 'vertigo'): boolean {
  if (effect === 'bleed') return !hasEquipment(target, 'E25');
  if (effect === 'vertigo') return !hasEquipment(target, 'E24');
  const back = target.cell + (target.owner === 0 ? -6 : 6);
  return !hasEquipment(target, 'E08') && back >= 0 && back < 24 && !game.units.some(unit => unit.cell === back);
}

function effectChoices(game: Game, pending: Extract<Pending, { kind: 'effect' }>): Effect[] {
  const target = unitById(game, pending.target);
  if (pending.printedEffect === 'anchor') return target && target.owner !== pending.owner ? ['anchor'] : [];
  if (pending.printedEffect === 'overstimulate') return unitById(game, pending.attacker) ? ['overstimulate'] : [];
  if (pending.printedEffect === 'bloodlust') return unitById(game, pending.attacker) ? ['bloodlust'] : [];
  if (pending.printedEffect && selfEffects.includes(pending.printedEffect) && pending.printedEffect !== 'purifying-flame') {
    const attacker = unitById(game, pending.attacker);
    return attacker && (pending.printedEffect !== 'false-promise' || attacker.printed?.doomed === undefined) ? [pending.printedEffect] : [];
  }
  if (pending.printedEffect === 'purifying-flame') {
    const attacker = unitById(game, pending.attacker);
    return attacker && remainingRes(attacker) >= 3 && attacker.printed?.['purifying-flame'] === undefined ? ['purifying-flame'] : [];
  }
  const eligible = (choices: Effect[]) => pending.printedEffect ? choices.filter(effect => effect === pending.printedEffect) : choices;
  if (pending.attackType === 'physical') {
    if (!target) return [];
    return eligible((['push', 'bleed', 'rend'] as const).filter(effect => effect === 'rend' || canApplyStatus(game, target, effect)));
  }
  if (target) return eligible(canApplyStatus(game, target, 'vertigo') ? ['vertigo'] : []);
  const victim = game.players[other(pending.owner)];
  return eligible(victim.hand.length ? ['amnesia', 'delirium'] : ['delirium']);
}

function playActions(game: Game, freeSpell?: CardInstance, sources = freeCells(game, rear(game.active))): Action[] {
  const owner = game.active;
  const player = game.players[owner];
  const actions: Action[] = [];
  for (const instance of freeSpell ? [freeSpell] : player.hand) {
    const card = CARDS[instance.id];
    if (!freeSpell && (player.matter < card.matter || player.focus < card.focus)) continue;
    if (card.kind === 'creature') {
      const cells = [...freeCells(game, front(owner)), ...(card.id === 'H01' ? freeCells(game, front(other(owner))) : [])];
      actions.push(...cells.map(cell => ({ type: 'play' as const, card: instance.uid, cell })));
    } else if (card.kind === 'equipment') {
      actions.push(...game.units.filter(unit => unit.owner === owner && canEquip(unit, card)).map(unit => ({ type: 'play' as const, card: instance.uid, target: unit.card.uid })));
    } else {
      for (const source of sources) {
        if (card.statusSpell) {
          const status = card.statusSpell;
          if ('remove' in status && status.remove === 'delirium') {
            if (player.delirium > 0) actions.push({ type: 'play', card: instance.uid, source });
          } else {
            const targets = game.units.filter(unit => 'apply' in status ? unit.owner !== owner && canApplyStatus(game, unit, status.apply) :
              unit.owner === owner && unit[status.remove === 'bleed' ? 'bleedOn' : 'stunUntil'] !== undefined);
            actions.push(...targets.map(unit => ({ type: 'play' as const, card: instance.uid, source, target: unit.card.uid })));
          }
        } else if (card.opponentLoss && !card.opponentLoss.some(([stat]) => game.players[other(owner)][stat] > 0)) {
          continue;
        } else if (card.spellEffect === 'heal-unit') {
          actions.push(...game.units.filter(unit => unit.owner === owner).map(unit => ({ type: 'play' as const, card: instance.uid, source, target: unit.card.uid })));
        } else if (card.spellEffect === 'damage-unit') {
          actions.push(...game.units.filter(unit => unit.owner !== owner).map(unit => ({ type: 'play' as const, card: instance.uid, source, target: unit.card.uid })));
        } else if (card.weaken) {
          const stat = card.weaken;
          const targets = game.units.filter(unit => unit.owner !== owner && unit.weakenUntil?.[stat] === undefined &&
            (stat === 'base' || (stat === 'move' ? CARDS[unit.card.id].mov !== 'astral' :
              attackTypes(unit).some(type => attackDamage(unit, undefined, type, false)[stat] > 0))));
          actions.push(...targets.map(unit => ({ type: 'play' as const, card: instance.uid, source, target: unit.card.uid })));
        } else if (card.spellEffect === 'fracture' || card.spellEffect === 'ward') {
          actions.push(...game.units.filter(unit => card.spellEffect === 'ward' ? unit.owner === owner && !unit.warded : unit.owner !== owner && !unit.fractured)
            .map(unit => ({ type: 'play' as const, card: instance.uid, source, target: unit.card.uid })));
        } else if (card.spellEffect === 'lower-res' || card.spellEffect === 'raise-res' || card.spellEffect === 'mirror') {
          actions.push(...game.units.filter(unit => card.spellEffect === 'lower-res' ? unit.owner !== owner && remainingRes(unit) + unit.damage > 1 : unit.owner === owner && (card.spellEffect !== 'mirror' || !unit.mirrorAttack))
            .map(unit => ({ type: 'play' as const, card: instance.uid, source, target: unit.card.uid })));
        } else if (card.spellEffect === 'recast') {
          if (freeSpell) continue;
          for (const recast of player.grave.filter(c => CARDS[c.id].kind === 'spell' && CARDS[c.id].spellEffect !== 'recast')) {
            const players: Game['players'] = [...game.players];
            players[owner] = { ...player, hand: player.hand.filter(c => c.uid !== instance.uid), grave: player.grave.filter(c => c.uid !== recast.uid) };
            for (const nested of playActions({ ...game, players }, recast, [source])) actions.push({ ...nested, card: instance.uid, recast: recast.uid });
          }
        } else if (card.spellEffect === 'relay') {
          for (const ally of game.units.filter(unit => unit.owner === owner)) {
            for (const replacement of player.grave.filter(c => CARDS[c.id].kind === 'creature')) {
              actions.push({ type: 'play', card: instance.uid, source, target: ally.card.uid, choice: replacement.uid });
            }
          }
        } else if (card.spellEffect === 'bounce-ally' || card.spellEffect === 'bounce-enemy' || card.spellEffect === 'swap-control') {
          for (const unit of game.units.filter(unit => (unit.owner === owner) === (card.spellEffect === 'bounce-ally'))) {
            const play = { type: 'play' as const, card: instance.uid, source, target: unit.card.uid };
            if (card.spellEffect === 'swap-control') {
              for (const ally of game.units.filter(piece => piece.owner === owner)) actions.push({ ...play, unit: ally.card.uid });
            } else actions.push(play);
          }
        } else if (card.spellEffect === 'forge') {
          for (const ally of game.units.filter(unit => unit.owner === owner)) for (const item of player.grave.filter(c => CARDS[c.id].kind === 'equipment' && canEquip(ally, CARDS[c.id])))
            actions.push({ type: 'play', card: instance.uid, source, target: ally.card.uid, choice: item.uid });
        } else if (card.spellEffect === 'disarm' || card.spellEffect === 'usurp' || card.spellEffect === 'swap-gear') {
          for (const foe of game.units.filter(unit => unit.owner !== owner)) for (const incoming of equippedItems(foe)) {
            const play = { type: 'play' as const, card: instance.uid, source, target: foe.card.uid, choice: incoming.uid };
            if (card.spellEffect === 'disarm') actions.push(play);
            else for (const ally of game.units.filter(unit => unit.owner === owner)) {
              if (card.spellEffect === 'usurp' && canEquip(ally, CARDS[incoming.id])) actions.push({ ...play, unit: ally.card.uid });
              if (card.spellEffect === 'swap-gear') for (const outgoing of equippedItems(ally))
                if (canEquip(ally, CARDS[incoming.id], outgoing.uid) && canEquip(foe, CARDS[outgoing.id], incoming.uid)) actions.push({ ...play, unit: ally.card.uid, item: outgoing.uid });
            }
          }
        } else if (card.pact) {
          for (const gift of player.hand) if (gift.uid !== instance.uid && CARDS[gift.id].kind === card.pact.gift) {
            for (const choice of ['0', '1']) actions.push({ type: 'play', card: instance.uid, source, target: gift.uid, choice });
          }
        } else if (card.recallKind) {
          actions.push(...player.grave.filter(c => CARDS[c.id].kind === card.recallKind).map(c => ({ type: 'play' as const, card: instance.uid, source, target: c.uid })));
        } else if ((card.spellEffect === 'draw' && !player.deck.length) || (card.spellEffect === 'draw-grave' && !player.grave.length) || (card.spellEffect === 'steal' && !game.players[other(owner)].hand.length) ||
          (card.spellEffect === 'reorder-deck' && !player.deck.length) || (card.spellEffect === 'peek-hand' && !game.players[other(owner)].hand.length) ||
          (card.spellEffect === 'peek-mixed' && !player.deck.length && !game.players[other(owner)].hand.length)) {
          continue;
        } else if (card.id === 'H03') {
          actions.push(...game.units.filter(unit => unit.owner !== owner && [1, 2].includes(row(unit.cell))).map(unit => ({ type: 'play' as const, card: instance.uid, source, target: unit.card.uid })));
        } else if (card.id === 'M04') {
          actions.push(...player.grave.filter(c => CARDS[c.id].family === 'mind' && CARDS[c.id].kind === 'creature').map(c => ({ type: 'play' as const, card: instance.uid, source, target: c.uid })));
        } else {
          actions.push({ type: 'play', card: instance.uid, source });
        }
      }
    }
  }
  return actions;
}

export function attackActions(game: Pick<Game, 'units'>, attacker: Unit): Action[] {
  const original = CARDS[attacker.card.id].attack!;
  const types = attackTypes(attacker);
  const enemy = other(attacker.owner);
  const reachable = game.units.filter(target => target.owner === enemy &&
    (original === 'physical' ? adjacent(attacker.cell, target.cell) : column(attacker.cell) === column(target.cell)),
  );
  const spotlight = reachable.filter(unit => unit.printed?.spotlight !== undefined && adjacent(attacker.cell, unit.cell)).sort((a, b) => a.cell - b.cell)[0];
  const targets = [...new Set(reachable.map(target => (spotlight ?? target).card.uid))];
  const blocked = game.units.some(unit => unit.owner === enemy && column(unit.cell) === column(attacker.cell));
  if (!blocked && (original === 'mental' || row(attacker.cell) === rear(enemy))) targets.push(`mage-${enemy}`);
  return targets.flatMap(target => types.map(attackType => ({ type: 'attack' as const, unit: attacker.card.uid, target, attackType })));
}

export function legalActions(game: Game): Action[] {
  if (game.phase === 'finished') return [];
  const pending = game.pending;
  if (pending?.kind === 'opportunity') {
    const mover = unitById(game, pending.target)!;
    return opportunityAttackers(game, mover).map(unit => ({ type: 'opportunity', unit: unit.card.uid }));
  }
  if (pending?.kind === 'effect') return effectChoices(game, pending).map(effect => ({ type: 'effect', effect }));
  if (pending?.kind === 'recover') return pending.cards.map(card => ({ type: 'recover', card: card.uid }));
  if (pending?.kind === 'insight') {
    if (!pending.reorder || pending.deck.length < 2) return [{ type: 'resolve-insight' }];
    const orders = pending.deck.length === 2 ? ['01', '10'] : ['012', '021', '102', '120', '201', '210'];
    return orders.map(choice => ({ type: 'resolve-insight', choice }));
  }
  if (pending?.kind === 'chain') {
    const gear = activeChainGear(game);
    const continuation: Action[] = !gear ? eligibleChains(game).map(choice => ({ type: 'choose-chain', choice }))
      : gear === 'E20' && game.chain!.nextRoll === undefined ? [{ type: 'roll-chain' }] : chainAttacks(game, gear);
    return [...continuation, { type: 'finish-chain' }];
  }
  if (pending?.kind === 'reincarnate') {
    const player = game.players[pending.owner];
    return [{ type: 'reincarnate', choice: 'no' }, ...(player.matter >= 1 && player.focus >= 1 ? [{ type: 'reincarnate' as const, choice: 'yes' }] : [])];
  }
  const player = game.players[game.active];
  if (game.phase === 'recharge') return ['matter', 'focus', 'both'].map(choice => ({ type: 'recharge', choice }));
  if (game.phase === 'discard') return player.hand.length > 7 ? player.hand.map(card => ({ type: 'discard', card: card.uid })) : [{ type: 'end' }];
  const actions: Action[] = [{ type: 'end' }];
  if (game.phase === 'deploy') {
    actions.push(...playActions(game));
  } else if (game.phase === 'scrap') {
    if (!player.scrapped) actions.push(...player.grave.filter(card => CARDS[card.id].family === 'body' && CARDS[card.id].kind === 'creature').map(card => ({ type: 'scrap' as const, card: card.uid })));
  } else {
    for (const unit of game.units.filter(unit => unit.owner === game.active && enabled(game, unit))) {
      if (game.phase === 'move' && !unit.moved) actions.push(...movementPaths(game, unit).map(path => ({ type: 'move' as const, unit: unit.card.uid, cell: path.at(-1)!, path })));
      if (game.phase === 'combat' && !unit.attacked) actions.push(...attackActions(game, unit));
    }
  }
  return actions;
}

export function checkVictory(game: Game, rng: Rng = Math.random): boolean {
  if (game.phase === 'finished') return true;
  const defeated = game.players.map(player => player.health <= 0 || player.sanity <= 0);
  if (!defeated.some(Boolean)) return false;
  let winner: Owner;
  if (defeated[0] && defeated[1]) {
    const [a, b] = game.players.map(player => Math.max(0, player.health, player.sanity));
    if (a !== b) winner = a > b ? 0 : 1;
    else {
      let first: number, second: number;
      do {
        [first, second] = pairedRoll(game, 'Desempate', rng);
        if (first === second) game.log.push({ text: 'Empate de desempate: ambos vuelven a tirar.' });
      } while (first === second);
      winner = first > second ? 0 : 1;
    }
  } else winner = defeated[0] ? 1 : 0;
  game.winner = winner;
  game.phase = 'finished';
  if (game.pending?.kind === 'reincarnate') game.players[game.pending.owner].grave.push(game.pending.card);
  if (game.pending?.kind === 'recover') game.players[game.pending.owner].grave.push(...game.pending.cards);
  for (const item of game.recoveries?.splice(0) ?? []) game.players[item.owner].grave.push(...item.cards);
  game.pending = undefined;
  delete game.chain;
  for (const item of game.reincarnations.splice(0)) game.players[item.owner].grave.push(item.card);
  game.log.push({ text: `${game.players[winner].name} gana la partida.` });
  return true;
}

function beginTurn(game: Game, rng: Rng, observer?: MatchObserver): void {
  const player = game.players[game.active];
  player.turns++;
  player.scrapped = false;
  game.turn++;
  game.phase = 'recharge';
  for (const unit of game.units.filter(unit => unit.owner === game.active)) {
    unit.moved = false; unit.attacked = false;
    delete unit.astralReady;
    if (hasEquipment(unit, 'E12')) unit.damage = Math.max(0, unit.damage - 1);
    if (unit.printed) for (const effect of hitProtections) {
      if (unit.printed[effect] !== undefined && unit.printed[effect]! <= player.turns) delete unit.printed[effect];
    }
    if (unit.printed?.['purifying-flame']) {
      const healed = unit.damage > 0;
      unit.damage = Math.max(0, unit.damage - 1);
      if (!--unit.printed['purifying-flame']) delete unit.printed['purifying-flame'];
      if (healed) game.log.push({ text: `${CARDS[unit.card.id].name} recupera 1 RES por Llama purificadora.` });
    }
  }
  game.log.push({ text: `Turno ${game.turn}: ${player.name}.` });
  if (player.delirium > 0) {
    player.delirium--;
    if (player.sanity > 0) observer?.mageDamage(other(game.active), game.turn);
    player.sanity = Math.max(0, player.sanity - 2);
    game.log.push({ text: `${player.name} pierde 2 de Cordura por Delirio.` });
    if (checkVictory(game, rng)) return;
  }
  const drawn = player.deck.shift();
  if (drawn) { player.hand.push(drawn); game.log.push({ text: `${player.name} roba una carta.` }); }
  else {
    player.sanity = Math.max(0, player.sanity - 1);
    game.log.push({ text: `${player.name} pierde 1 de Cordura por mazo vacío.` });
    checkVictory(game, rng);
  }
}

function nextTurn(game: Game, rng: Rng, observer?: MatchObserver): void {
  for (const unit of game.units) delete unit.evadeAttempts;
  game.active = other(game.active);
  beginTurn(game, rng, observer);
}

function cleanup(game: Game): void {
  const player = game.players[game.active];
  player.matter = Math.min(5, player.matter);
  player.focus = Math.min(5, player.focus);
  for (const unit of game.units.filter(unit => unit.owner === game.active)) {
    if (unit.stunUntil !== undefined && unit.stunUntil <= player.turns) delete unit.stunUntil;
    if (unit.bleedOn !== undefined && unit.bleedOn <= player.turns) delete unit.bleedOn;
    if (unit.weakenUntil) {
      for (const stat of Object.keys(unit.weakenUntil) as (keyof typeof unit.weakenUntil)[]) if (unit.weakenUntil[stat]! <= player.turns) delete unit.weakenUntil[stat];
      if (!Object.keys(unit.weakenUntil).length) delete unit.weakenUntil;
    }
    if (unit.printed) {
      for (const effect of ['anchor', 'overstimulate', 'bloodlust'] as const) if (unit.printed[effect] !== undefined && unit.printed[effect]! <= player.turns) delete unit.printed[effect];
      if (!Object.keys(unit.printed).length) delete unit.printed;
    }
  }
  game.phase = 'discard';
}

function discardRandom(game: Game, owner: Owner, highest: boolean, rng: Rng): void {
  const player = game.players[owner];
  if (!player.hand.length) return;
  const cost = (card: CardInstance) => CARDS[card.id].matter + CARDS[card.id].focus;
  const maximum = Math.max(...player.hand.map(cost));
  const candidates = highest ? player.hand.filter(card => cost(card) === maximum) : player.hand;
  const selected = candidates[randomIndex(candidates.length, rng)];
  player.hand = player.hand.filter(card => card.uid !== selected.uid);
  player.grave.push(selected);
  game.log.push({ text: `${player.name} descarta ${CARDS[selected.id].name}${highest ? ' por crítico mental' : ' por Amnesia'}.` });
}

function restoreMage(player: Player, equipment: CardId): void {
  if (equipment === 'E04' || equipment === 'E11') player.health = Math.min(20, player.health + 1);
  else if (equipment === 'E19' || equipment === 'E22') player.sanity = Math.min(20, player.sanity + 1);
  else if (equipment === 'E32' || equipment === 'E36') {
    const delta = Math.sign(player.health - player.sanity);
    player.health = Math.min(20, player.health + 1 - delta);
    player.sanity = Math.min(20, player.sanity + 1 + delta);
  }
}

function sendFallenCard(game: Game, owner: Owner, card: CardInstance): void {
  if (CARDS[card.id].family === 'hybrid') game.reincarnations.push({ owner, card });
  else game.players[owner].grave.push(card);
}

function destroy(game: Game, target: Unit): void {
  game.units = game.units.filter(unit => unit.card.uid !== target.card.uid);
  game.log.push({ text: `${CARDS[target.card.id].name} es destruido.` });
  const cards = [target.card, ...equippedItems(target)];
  if (hasEquipment(target, 'E21')) (game.recoveries ??= []).push({ owner: target.owner, cards });
  else for (const card of cards) sendFallenCard(game, target.owner, card);
  for (const item of equippedItems(target)) {
    if (item.id === 'E11' || item.id === 'E22' || item.id === 'E36') restoreMage(game.players[target.owner], item.id);
  }
  if (hasEquipment(target, 'E34')) {
    const nearby = game.units.filter(unit => adjacent(unit.cell, target.cell));
    for (const unit of nearby) if (unitById(game, unit.card.uid)) damageUnit(game, unit, 1);
  }
}

function damageUnit(game: Game, target: Unit, amount: number): void {
  target.damage += amount;
  if (remainingRes(target) > 0) return;
  const crown = equippedItems(target).find(item => item.id === 'E17');
  if (target.printed?.doomed === undefined && crown) {
    game.players[target.owner].grave.push(crown);
    if (target.equipment?.uid === crown.uid) delete target.equipment;
    else target.extraEquipment = target.extraEquipment?.filter(item => item.uid !== crown.uid);
    const maximum = remainingRes(target) + target.damage;
    target.resPenalty -= Math.max(0, 1 - maximum);
    target.damage = remainingRes(target) + target.damage - 1;
    return;
  }
  if (target.printed?.doomed === undefined && target.printed?.['false-promise'] !== undefined) {
    delete target.printed['false-promise'];
    const maximum = remainingRes(target) + target.damage;
    target.resPenalty -= Math.max(0, 1 - maximum);
    target.damage = remainingRes(target) + target.damage - 1;
    target.printed.doomed = game.players[target.owner].turns + 1;
    game.log.push({ text: `${CARDS[target.card.id].name} sobrevive con 1 RES por Falsa promesa y queda condenada.` });
  } else destroy(game, target);
}

function strikeUnit(game: Game, attacker: Unit, target: Unit, amount: number): void {
  if (!unitById(game, target.card.uid)) return;
  damageUnit(game, target, amount);
  if (amount > 0 && attacker.owner !== target.owner && !unitById(game, target.card.uid)) {
    for (const item of equippedItems(attacker)) {
      if (item.id === 'E04' || item.id === 'E19' || item.id === 'E32') restoreMage(game.players[attacker.owner], item.id);
    }
  }
}

function settle(game: Game): void {
  if (game.phase === 'finished' || game.pending) return;
  const recovery = game.recoveries?.shift();
  if (recovery) { game.pending = { kind: 'recover', ...recovery }; return; }
  while (game.reincarnations.length) {
    const item = game.reincarnations.shift()!;
    const player = game.players[item.owner];
    if (player.matter >= 1 && player.focus >= 1) {
      game.pending = { kind: 'reincarnate', ...item };
      return;
    }
    player.grave.push(item.card);
  }
  if (game.chain) {
    const gear = activeChainGear(game);
    const candidates = gear ? (chainAttacks(game, gear).length ? [gear] : []) : eligibleChains(game);
    if (!candidates.length) delete game.chain;
    else {
      if (!gear && candidates.length === 1) game.chain.gear = candidates[0];
      game.pending = { kind: 'chain', owner: game.active, target: game.chain.target };
    }
  }
}

function completeMove(game: Game, uid: string, cell: number): void {
  const unit = unitById(game, uid);
  if (!unit) return;
  if (unit.bleedOn === game.players[unit.owner].turns) {
    delete unit.bleedOn;
    game.log.push({ text: `${CARDS[unit.card.id].name} sufre 1 por Hemorragia antes de moverse.` });
    damageUnit(game, unit, 1);
    if (!unitById(game, uid)) return;
  }
  game.log.push({ text: `${CARDS[unit.card.id].name}: ${coordinate(unit.cell)} → ${coordinate(cell)}.` });
  unit.cell = cell;
}

function changeController(game: Game, unit: Unit): void {
  const nextOwner = other(unit.owner);
  const offset = game.players[nextOwner].turns - game.players[unit.owner].turns;
  unit.owner = nextOwner;
  unit.bornOn += offset;
  if (unit.bleedOn !== undefined) unit.bleedOn += offset;
  if (unit.stunUntil !== undefined) unit.stunUntil += offset;
  if (unit.weakenUntil) {
    for (const stat of Object.keys(unit.weakenUntil) as (keyof typeof unit.weakenUntil)[]) unit.weakenUntil[stat]! += offset;
  }
  if (unit.printed) {
    for (const effect of ['anchor', 'overstimulate', 'bloodlust', ...hitProtections, 'false-promise', 'doomed'] as const) {
      if (unit.printed[effect] !== undefined) unit.printed[effect]! += offset;
    }
  }
}

function play(game: Game, action: Action, rng: Rng, observer?: MatchObserver, freeSpell?: CardInstance): void {
  const player = game.players[game.active];
  const instance = freeSpell ?? player.hand.find(card => card.uid === action.card)!;
  const card = CARDS[instance.id];
  if (!freeSpell) {
    player.hand = player.hand.filter(c => c.uid !== instance.uid);
    player.matter -= card.matter;
    player.focus -= card.focus;
  }
  game.log.push({ text: `${player.name} ${freeSpell ? 'relanza' : 'juega'} ${card.name}${action.cell !== undefined ? ` en ${coordinate(action.cell)}` : action.source !== undefined ? ` desde ${coordinate(action.source)}` : ''}.` });
  if (card.kind === 'creature') game.units.push(makeUnit(instance, game.active, action.cell!, player.turns));
  else if (card.kind === 'equipment') {
    const unit = unitById(game, action.target)!;
    equip(unit, instance);
  }
  else {
    if (card.spellEffect === 'recast') {
      const [recast] = player.grave.splice(player.grave.findIndex(c => c.uid === action.recast), 1);
      play(game, action, rng, observer, recast);
    }
    if (card.spellEffect === 'relay' || card.spellEffect === 'bounce-ally' || card.spellEffect === 'bounce-enemy') {
      const unit = unitById(game, action.target)!;
      const leaving = [unit.card, ...equippedItems(unit)];
      if (card.spellEffect === 'relay') {
        const [replacement] = player.grave.splice(player.grave.findIndex(c => c.uid === action.choice), 1);
        game.units[game.units.indexOf(unit)] = makeUnit(replacement, unit.owner, unit.cell, player.turns);
        player.grave.push(...leaving);
      } else {
        game.units = game.units.filter(piece => piece !== unit);
        game.players[unit.owner].hand.push(...leaving);
      }
    }
    if (card.spellEffect === 'swap-control') {
      const foe = unitById(game, action.target)!;
      const ally = unitById(game, action.unit)!;
      [ally.cell, foe.cell] = [foe.cell, ally.cell];
      changeController(game, ally);
      changeController(game, foe);
    }
    if (card.opponentLoss) for (const [stat, amount] of card.opponentLoss) {
      const enemy = game.players[other(game.active)];
      if ((stat === 'health' || stat === 'sanity') && amount > 0 && enemy[stat] > 0) observer?.mageDamage(game.active, game.turn);
      enemy[stat] = Math.max(0, enemy[stat] - amount);
    }
    if (card.spellEffect === 'heal-unit') {
      const target = unitById(game, action.target)!;
      target.damage = Math.max(0, target.damage - 2);
    }
    if (card.spellEffect === 'damage-unit') damageUnit(game, unitById(game, action.target)!, 2);
    if (card.weaken) {
      const target = unitById(game, action.target)!;
      (target.weakenUntil ??= {})[card.weaken] = game.players[target.owner].turns + 1;
    }
    if (card.spellEffect === 'fracture') unitById(game, action.target)!.fractured = true;
    if (card.spellEffect === 'ward') unitById(game, action.target)!.warded = true;
    if (card.spellEffect === 'mirror') unitById(game, action.target)!.mirrorAttack = true;
    if (card.spellEffect === 'raise-res' || card.spellEffect === 'lower-res') {
      const target = unitById(game, action.target)!;
      if (card.spellEffect === 'raise-res') target.resBonus = (target.resBonus ?? 0) + 2;
      else {
        target.resPenalty += Math.min(2, remainingRes(target) + target.damage - 1);
        damageUnit(game, target, 0);
      }
    }
    if (card.spellEffect === 'forge') {
      const item = player.grave.find(c => c.uid === action.choice)!;
      player.grave = player.grave.filter(c => c.uid !== item.uid);
      equip(unitById(game, action.target)!, item);
    } else if (card.spellEffect === 'disarm' || card.spellEffect === 'usurp' || card.spellEffect === 'swap-gear') {
      const foe = unitById(game, action.target)!;
      const incoming = equippedItems(foe).find(c => c.uid === action.choice)!;
      const ally = unitById(game, action.unit);
      unequip(foe, incoming);
      if (ally) {
        if (action.item) {
          const outgoing = equippedItems(ally).find(c => c.uid === action.item)!;
          unequip(ally, outgoing);
          equip(foe, outgoing);
        }
        equip(ally, incoming);
      } else game.players[foe.owner].grave.push(incoming);
      damageUnit(game, foe, 0);
      if (ally && unitById(game, ally.card.uid)) damageUnit(game, ally, 0);
    }
    if (card.statusSpell) {
      const status = card.statusSpell;
      if ('apply' in status) applyUnitEffect(game, unitById(game, action.target)!, status.apply);
      else if (status.remove === 'delirium') player.delirium = 0;
      else delete unitById(game, action.target)![status.remove === 'bleed' ? 'bleedOn' : 'stunUntil'];
    }
    if (card.id === 'C04') player.health = Math.min(20, player.health + 3);
    if (card.id === 'M03') player.sanity = Math.min(20, player.sanity + 3);
    if (card.healing) {
      const { health, sanity } = player;
      const { bar, amount } = card.healing;
      player.health = Math.min(20, health + (bar === 'health' || (bar === 'lower' && health < sanity) ? amount : bar === 'lower' && health === sanity ? amount / 2 : 0));
      player.sanity = Math.min(20, sanity + (bar === 'sanity' || (bar === 'lower' && sanity < health) ? amount : bar === 'lower' && health === sanity ? amount / 2 : 0));
    }
    if (card.spellEffect === 'draw') player.hand.push(...player.deck.splice(0, 2));
    if (card.spellEffect === 'draw-grave') {
      for (let i = 0; i < 2 && player.grave.length; i++) player.hand.push(...player.grave.splice(randomIndex(player.grave.length, rng), 1));
    }
    if (card.spellEffect === 'steal') {
      const hand = game.players[other(game.active)].hand;
      player.hand.push(...hand.splice(randomIndex(hand.length, rng), 1));
    }
    if (card.spellEffect === 'reorder-deck' || card.spellEffect === 'peek-hand' || card.spellEffect === 'peek-mixed') {
      const reorder = card.spellEffect === 'reorder-deck';
      const mixed = card.spellEffect === 'peek-mixed';
      const pool = [...game.players[other(game.active)].hand];
      const count = Math.min(pool.length, reorder ? 0 : mixed ? 2 : 4);
      const hand = Array.from({ length: count }, () => pool.splice(randomIndex(pool.length, rng), 1)[0]);
      game.pending = { kind: 'insight', owner: game.active, reorder, hand, deck: player.deck.slice(0, reorder ? 3 : mixed ? 1 : 0) };
    }
    if (card.pact) {
      const gift = player.hand.findIndex(c => c.uid === action.target);
      game.players[other(game.active)].hand.push(...player.hand.splice(gift, 1));
      for (const [key, amount] of card.pact.rewards[action.choice === '1' ? 1 : 0]) {
        player[key] = key === 'health' || key === 'sanity' ? Math.min(20, player[key] + amount) : player[key] + amount;
      }
    }
    if (card.id === 'M04' || card.recallKind) {
      const recalled = player.grave.find(c => c.uid === action.target)!;
      player.grave = player.grave.filter(c => c.uid !== recalled.uid);
      player.hand.push(recalled);
    }
    if (card.id === 'H03') {
      const target = unitById(game, action.target)!;
      const enemy = game.players[target.owner];
      damageUnit(game, target, 2);
      if (enemy.sanity > 0 && target.owner !== game.active) observer?.mageDamage(game.active, game.turn);
      enemy.sanity = Math.max(0, enemy.sanity - 2);
      game.log.push({ text: 'Proyección causa 2 a la criatura y 2 a la Cordura de su Mago.' });
    }
    player.grave.push(instance);
    if (!freeSpell) checkVictory(game, rng);
  }
}

function redistributeHit(game: Game, target: Unit, attacker: Unit, amount: number): number {
  const printed = target.printed;
  if (!printed || amount <= 0 || (printed.scapegoat === undefined && printed['knights-promise'] === undefined)) return amount;
  const nearby = game.units.filter(unit => unit !== attacker && adjacent(unit.cell, target.cell));
  const transfer = (recipient: Unit, damage: number, name: string) => {
    game.log.push({ text: `${name}: ${CARDS[recipient.card.id].name} recibe ${damage} de daño.` });
    damageUnit(game, recipient, damage);
  };
  if (printed.scapegoat !== undefined) {
    delete printed.scapegoat;
    const recipient = nearby.sort((a, b) => remainingRes(b) - remainingRes(a) || CARDS[a.card.id].atk! - CARDS[b.card.id].atk! || a.cell - b.cell)[0];
    if (recipient) { transfer(recipient, amount, 'Chivo expiatorio'); return 0; }
  } else {
    delete printed['knights-promise'];
    for (const ally of nearby.filter(unit => unit.owner === target.owner).sort((a, b) => a.cell - b.cell)) {
      if (amount === 0) break;
      if (!unitById(game, ally.card.uid)) continue;
      amount--;
      transfer(ally, 1, 'Promesa de los Caballeros');
    }
  }
  return amount;
}

function hiisiEvades(game: Game, target: Unit, needle: boolean, result: number, rng: Rng): boolean {
  if (needle || !hasEquipment(target, 'E30') || (target.evadeAttempts ?? 0) >= 4) return false;
  target.evadeAttempts = (target.evadeAttempts ?? 0) + 1;
  const dodged = die(game, 'Cuerno de Hiisi', rng, target.owner) > result;
  if (dodged) game.log.push({ text: 'Cuerno de Hiisi evita el golpe.' });
  return dodged;
}

function ordinaryEvades(game: Game, attacker: Unit, target: Unit, result: number, rng: Rng): boolean {
  if (hasEquipment(attacker, 'E13')) return false;
  if (hasEquipment(target, 'E23') && !target.evadeUsed) {
    target.evadeUsed = true;
    game.log.push({ text: 'Velo Esquivo evita el ataque.' });
    return true;
  }
  return hiisiEvades(game, target, false, result, rng);
}

export const incomingDamage = (target: Unit, amount: number) => {
  let damage = Math.floor(amount * (target.fractured ? 2 : 1) / (target.warded ? 2 : 1));
  for (const item of equippedItems(target)) if (CARDS[item.id].equipmentEffect === 'armor' && damage >= 2) damage--;
  return damage;
};

function consumeIncomingDamage(target: Unit, amount: number): number {
  if (amount <= 0) return amount;
  const modified = incomingDamage(target, amount);
  delete target.fractured;
  delete target.warded;
  return modified;
}

function directHit(game: Game, attacker: Unit, target: Unit, amount: number): { dealt: number; applied?: number } {
  if (amount > 0 && target.printed?.guard !== undefined && !hasEquipment(attacker, 'E06')) {
    delete target.printed.guard;
    amount--;
    game.log.push({ text: 'Guardia reduce el daño en 1.' });
  }
  if (amount > 0 && target.printed?.spotlight !== undefined) amount++;
  amount = consumeIncomingDamage(target, amount);
  const dealt = amount;
  amount = redistributeHit(game, target, attacker, amount);
  if (!unitById(game, target.card.uid)) return { dealt };
  strikeUnit(game, attacker, target, amount);
  if (amount > 0 && unitById(game, attacker.card.uid)) {
    const survived = !!unitById(game, target.card.uid);
    if (survived && hasEquipment(target, 'E10')) damageUnit(game, attacker, 1);
    else if (!survived && hasEquipment(target, 'E14')) damageUnit(game, attacker, amount);
  }
  return { dealt, applied: amount };
}

function chainGear(unit?: Unit): ChainGear[] {
  return unit ? CHAIN_GEAR.filter(id => hasEquipment(unit, id)) : [];
}

export function activeChainGear(game: Game): ChainGear | undefined {
  if (!game.chain) return;
  const equipped = chainGear(unitById(game, game.chain.unit));
  return game.chain.gear ?? (equipped.length === 1 ? equipped[0] : undefined);
}

function eligibleChains(game: Game): ChainGear[] {
  return chainGear(unitById(game, game.chain?.unit)).filter(gear => chainAttacks(game, gear).length);
}

function chainAttacks(game: Game, gear: ChainGear): Action[] {
  const chain = game.chain;
  const attacker = unitById(game, chain?.unit);
  if (!chain || !attacker || !enabled(game, attacker) || !hasEquipment(attacker, gear)) return [];
  return attackActions(game, attacker).filter(action => {
    if (action.target !== chain.target) return gear !== 'E05' && !chain.visited.includes(action.target!);
    if (gear === 'E35') return false;
    if (gear === 'E05' && chain.repeats > 0 && chain.firstRoll === 6) return false;
    const damage = attackDamage(attacker, unitById(game, action.target), action.attackType!, false, chain.repeats + Number(gear === 'E20'));
    return damage.physical + damage.mental > 0;
  });
}

export function attackDamage(attacker: Unit, target: Unit | undefined, type: AttackType, critical: boolean, penalty = 0) {
  const criticalType = equippedItems(attacker).some(item => item.id.startsWith('E')) ? CARDS[attacker.card.id].attack! : type;
  const base = Math.max(0, Math.max(1, CARDS[attacker.mirrorAttack && target ? target.card.id : attacker.card.id].atk! - (attacker.weakenUntil?.base === undefined ? 0 : 2)) + Number(attacker.printed?.bloodlust !== undefined) - penalty);
  const mythic = hasEquipment(attacker, 'E31') ? attacker.moved ? 1 : 2 : 0;
  const boost = Number(hasEquipment(attacker, 'H06')) + Number(hasEquipment(attacker, 'H14'));
  let physical = (type === 'physical' ? base + boost : 0) + Number(hasEquipment(attacker, 'E02')) + mythic;
  let mental = (type === 'mental' ? base + boost : 0) + Number(hasEquipment(attacker, 'E18')) + mythic;
  if (physical > 1 && attacker.weakenUntil?.physical !== undefined) physical--;
  if (mental > 1 && attacker.weakenUntil?.mental !== undefined) mental--;
  if (critical && criticalType === 'physical') physical += 2;
  if (target && !hasEquipment(attacker, 'E06')) {
    physical = Math.max(0, physical - Number(hasEquipment(target, 'E03')) - Number(hasEquipment(target, 'E26')));
    mental = Math.max(0, mental - Number(hasEquipment(target, 'E16')) - Number(hasEquipment(target, 'E26')));
  }
  return { physical, mental, criticalType };
}

function attack(game: Game, action: Action, rng: Rng, observer?: MatchObserver): void {
  const attacker = unitById(game, action.unit)!;
  const card = CARDS[attacker.card.id];
  const chain = game.chain;
  const gear = activeChainGear(game);
  const repeat = !!chain && chain.target === action.target;
  if (game.pending?.kind === 'chain') game.pending = undefined;
  const result = chain?.nextRoll ?? (repeat && gear === 'E05' && chain.repeats === 0 ? chain.firstRoll : die(game, `${card.name}, ataque ${action.attackType === 'physical' ? 'físico' : 'mental'}`, rng));
  if (chain?.nextRoll !== undefined) delete chain.nextRoll;
  if (gear === 'E05' && repeat && chain!.repeats > 0 && result <= chain!.firstRoll) {
    game.log.push({ text: `La cadena termina: ${result} no supera la primera tirada (${chain!.firstRoll}).` });
    delete game.chain;
    return;
  }
  const penalty = repeat ? chain!.repeats + Number(gear === 'E20') : 0;
  if (repeat) chain!.repeats++;
  const target = unitById(game, action.target);
  const critical = !repeat && result === 6;
  const { physical, mental, criticalType } = attackDamage(attacker, target, action.attackType!, critical, penalty);
  if (target) delete attacker.mirrorAttack;
  attacker.attacked = true;
  if (!chain && attacker.printed?.bloodlust !== undefined) delete attacker.printed.bloodlust;
  const dodged = !!target && ordinaryEvades(game, attacker, target, result, rng);
  let amount: number | undefined = physical + mental;
  let dealt = 0;
  if (target) {
    const sameLine = row(attacker.cell) === row(target.cell) || attacker.cell % 6 === target.cell % 6;
    const step = row(attacker.cell) === row(target.cell) ? Math.sign(target.cell - attacker.cell) : 6 * Math.sign(target.cell - attacker.cell);
    const behind = hasEquipment(attacker, 'E33') && sameLine && neighbors(target.cell).includes(target.cell + step)
      ? game.units.find(unit => unit.owner === target.owner && unit.cell === target.cell + step) : undefined;
    if (!dodged) {
      const hit = directHit(game, attacker, target, amount);
      amount = hit.applied;
      dealt += hit.dealt;
    }
    if (behind && unitById(game, behind.card.uid) && !ordinaryEvades(game, attacker, behind, result, rng)) {
      const secondary = attackDamage(attacker, behind, action.attackType!, critical, penalty);
      const hit = directHit(game, attacker, behind, secondary.physical + secondary.mental);
      dealt += hit.dealt;
      if (hit.applied !== undefined) game.log.push({ text: `Flecha Perforante: ${hit.applied} de daño a ${CARDS[behind.card.id].name}.` });
    }
  }
  else {
    const victim = game.players[other(attacker.owner)];
    dealt = Math.min(victim.health, physical) + Math.min(victim.sanity, mental);
    if (dealt > 0) observer?.mageDamage(attacker.owner, game.turn);
    victim.health = Math.max(0, victim.health - physical);
    victim.sanity = Math.max(0, victim.sanity - mental);
  }
  if (dealt > 0 && hasEquipment(attacker, 'E28') && unitById(game, attacker.card.uid)) attacker.damage = Math.max(0, attacker.damage - 1);
  if (dodged) {
    if (chain && gear === 'E35') {
      chain.target = action.target!;
      chain.visited.push(chain.target);
    } else delete game.chain;
    checkVictory(game, rng);
    return;
  }
  if (amount !== undefined) game.log.push({ text: `${amount} de daño a ${target ? CARDS[target.card.id].name : game.players[other(attacker.owner)].name}.` });
  if (checkVictory(game, rng)) return;
  if (dealt > 0 && unitById(game, attacker.card.uid)) {
    if (!chain && chainGear(attacker).length || chain && !repeat) {
      game.chain = { unit: attacker.card.uid, target: action.target!, firstRoll: gear === 'E20' && chain ? chain.firstRoll : result, repeats: 0, visited: [...(chain?.visited ?? []), action.target!], ...(chain?.gear ? { gear: chain.gear } : {}) };
    }
  } else if (chain) delete game.chain;
  if (!repeat && result === 6 && criticalType === 'mental') discardRandom(game, other(attacker.owner), true, rng);
  if (!repeat && result >= (card.attackEffect ? 4 : 3) && result <= 5) {
    const effect: Extract<Pending, { kind: 'effect' }> = { kind: 'effect', owner: attacker.owner, target: action.target!, attackType: action.attackType!, ...(card.attackEffect ? { printedEffect: card.attackEffect, attacker: attacker.card.uid } : {}) };
    // A destroyed unit is not a mage target merely because it left the board.
    if (target && !unitById(game, target.card.uid) && !selfEffects.includes(card.attackEffect!)) return;
    if (unitById(game, attacker.card.uid) && effectChoices(game, effect).length) game.pending = effect;
  }
}

function applyUnitEffect(game: Game, target: Unit, effect: Effect): void {
  if (hasEquipment(target, 'E07') && !target.statusShieldUsed) {
    target.statusShieldUsed = true;
    game.log.push({ text: 'Manta de Nemea previene el estado.', effectPrevented: true });
    return;
  }
  if (effect === 'anchor') (target.printed ??= {}).anchor = game.players[target.owner].turns + 1;
  if (effect === 'push') target.cell += target.owner === 0 ? -6 : 6;
  if (effect === 'bleed') target.bleedOn = game.players[target.owner].turns + 1;
  if (effect === 'vertigo') target.stunUntil = game.players[target.owner].turns + 1;
  if (effect === 'rend') { target.resPenalty++; damageUnit(game, target, 0); }
  game.log.push({ text: `${effect === 'bleed' ? 'Hemorragia' : effectNames[effect]} aplicado.` });
}

function applyEffect(game: Game, effect: Effect, rng: Rng): void {
  const pending = game.pending as Extract<Pending, { kind: 'effect' }>;
  const target = unitById(game, pending.target);
  game.pending = undefined;
  if (selfEffects.includes(effect)) {
    const attacker = unitById(game, pending.attacker)!;
    if (effect === 'purifying-flame') { attacker.damage += 2; (attacker.printed ??= {})[effect] = 3; }
    else (attacker.printed ??= {})[effect] = game.players[attacker.owner].turns + 1;
  }
  if (target && !selfEffects.includes(effect)) { applyUnitEffect(game, target, effect); return; }
  if (!target) {
    if (effect === 'amnesia') discardRandom(game, other(pending.owner), false, rng);
    if (effect === 'delirium') game.players[other(pending.owner)].delirium = 2;
  }
  game.log.push({ text: `${effect === 'bleed' ? 'Hemorragia' : effectNames[effect]} aplicado.` });
}

export function applyAction(game: Game, action: Action, rng: Rng = Math.random, observer?: MatchObserver): Game {
  if (!legalActions(game).some(candidate => actionKey(candidate) === actionKey(action))) throw new Error('Acción no disponible en este momento.');
  const next = structuredClone(game);
  const player = next.players[next.active];
  switch (action.type) {
    case 'recharge':
      player.matter += action.choice === 'matter' ? 2 : action.choice === 'both' ? 1 : 0;
      player.focus += action.choice === 'focus' ? 2 : action.choice === 'both' ? 1 : 0;
      next.log.push({ text: `${player.name} recarga ${action.choice === 'matter' ? '2 de Materia' : action.choice === 'focus' ? '2 de Foco' : '1 de Materia y 1 de Foco'}.` });
      next.phase = 'scrap';
      break;
    case 'end':
      if (next.phase === 'scrap') next.phase = 'deploy';
      else if (next.phase === 'deploy') {
        next.phase = 'move';
        for (const unit of maneuverTeleporters(next)) {
          unit.astralReady = die(next, `Teletransportador: ${CARDS[unit.card.id].name}`, rng) >= 4;
        }
      }
      else if (next.phase === 'move') next.phase = 'combat';
      else if (next.phase === 'combat') cleanup(next);
      else if (next.phase === 'discard') next.phase = 'end-turn';
      else {
        const doomed = next.units.filter(unit => unit.owner === next.active && unit.printed?.doomed !== undefined && unit.printed.doomed <= player.turns);
        for (const unit of doomed) if (unitById(next, unit.card.uid)) destroy(next, unit);
        for (const unit of next.units.filter(unit => unit.owner === next.active && hasEquipment(unit, 'E29'))) unit.tarascaRes = Math.min(6, (unit.tarascaRes ?? 0) + Number(!unit.moved) + Number(!unit.attacked));
        for (const unit of next.units) {
          if (unit.owner === next.active && unit.printed?.['false-promise'] !== undefined && unit.printed['false-promise'] <= player.turns) delete unit.printed['false-promise'];
        }
        observer?.turnEnd(next.active, next.units.filter(unit => unit.owner === next.active).length);
        if (!doomed.length || !checkVictory(next, rng)) nextTurn(next, rng, observer);
      }
      break;
    case 'play': play(next, action, rng, observer); break;
    case 'scrap': {
      const card = player.grave.find(card => card.uid === action.card)!;
      player.grave = player.grave.filter(c => c.uid !== card.uid);
      player.exile.push(card); player.matter++; player.scrapped = true;
      next.log.push({ text: `${player.name} desguaza ${CARDS[card.id].name}: +1 de Materia.` });
      break;
    }
    case 'move': {
      const mover = unitById(next, action.unit)!;
      mover.moved = true;
      if (opportunityAttackers(next, mover).length) next.pending = { kind: 'opportunity', owner: other(mover.owner), target: mover.card.uid, cell: action.cell! };
      else completeMove(next, mover.card.uid, action.cell!);
      break;
    }
    case 'opportunity': {
      const pending = next.pending as Extract<Pending, { kind: 'opportunity' }>;
      const mover = unitById(next, pending.target)!;
      const result = die(next, `Oportunidad de ${CARDS[unitById(next, action.unit)!.card.id].name}`, rng, pending.owner);
      next.pending = undefined;
      if (result >= 3 && !hiisiEvades(next, mover, hasEquipment(unitById(next, action.unit)!, 'E13'), result, rng)) strikeUnit(next, unitById(next, action.unit)!, mover, consumeIncomingDamage(mover, 1));
      completeMove(next, pending.target, pending.cell);
      break;
    }
    case 'attack': attack(next, action, rng, observer); break;
    case 'choose-chain': next.chain!.gear = action.choice as ChainGear; next.pending = undefined; break;
    case 'roll-chain': {
      const chain = next.chain!;
      const result = die(next, 'Mente Divina', rng);
      if (result >= chain.firstRoll) chain.nextRoll = result;
      else { next.log.push({ text: `Mente Divina termina: ${result} es menor que la primera tirada (${chain.firstRoll}).` }); delete next.chain; next.pending = undefined; }
      break;
    }
    case 'finish-chain': delete next.chain; next.pending = undefined; break;
    case 'effect': applyEffect(next, action.effect!, rng); break;
    case 'resolve-insight': {
      if (action.choice) {
        const pending = next.pending as Extract<Pending, { kind: 'insight' }>;
        next.players[pending.owner].deck.splice(0, pending.deck.length, ...Array.from(action.choice, index => pending.deck[Number(index)]));
      }
      next.pending = undefined;
      break;
    }
    case 'recover': {
      const pending = next.pending as Extract<Pending, { kind: 'recover' }>;
      const card = pending.cards.find(item => item.uid === action.card)!;
      next.players[pending.owner].hand.push(card);
      for (const otherCard of pending.cards) if (otherCard.uid !== card.uid) sendFallenCard(next, pending.owner, otherCard);
      next.pending = undefined;
      break;
    }
    case 'reincarnate': {
      const pending = next.pending as Extract<Pending, { kind: 'reincarnate' }>;
      const owner = next.players[pending.owner];
      if (action.choice === 'yes') {
        owner.matter--; owner.focus--;
        const slots = Math.min(3, owner.deck.length + 1);
        owner.deck.splice(owner.deck.length + 1 - slots + randomIndex(slots, rng), 0, pending.card);
        next.log.push({ text: `${CARDS[pending.card.id].name} reencarna en las últimas posiciones del mazo.` });
      } else owner.grave.push(pending.card);
      next.pending = undefined;
      break;
    }
    case 'discard': {
      const card = player.hand.find(c => c.uid === action.card)!;
      player.hand = player.hand.filter(c => c.uid !== card.uid); player.grave.push(card);
      next.log.push({ text: `${player.name} descarta ${CARDS[card.id].name} por exceso de mano.` });
      break;
    }
  }
  settle(next);
  return next;
}
