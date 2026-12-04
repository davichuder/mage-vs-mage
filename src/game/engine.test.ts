import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CARDS, makeDeck } from './cards.ts';
import { createGame, applyAction, legalActions, decisionOwner, makeUnit, checkVictory, movementPaths } from './engine.ts';
import type { Game, Unit, Action } from './engine.ts';

function seeded(seed = 42) {
  return () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
}
function rolls(...values: number[]) {
  let i = 0;
  return () => { assert.ok(i < values.length, 'Unexpected random draw'); return (values[i++] - 0.5) / 6; };
}
function fixture(phase: Game['phase'] = 'deploy'): Game {
  const game = createGame('hotseat', seeded());
  game.active = 0; game.phase = phase; game.turn = 3;
  for (const player of game.players) { player.turns = 2; player.hand = []; player.deck = []; player.matter = 10; player.focus = 10; player.grave = []; }
  game.units = []; game.log = []; game.pending = undefined; game.reincarnations = [];
  return game;
}
function unit(game: Game, id: keyof typeof CARDS, owner: 0 | 1, cell: number, uid = `${id}-${game.units.length}`): Unit {
  const result = makeUnit({ uid, id }, owner, cell, 0);
  game.units.push(result); return result;
}
function choose(game: Game, type: Action['type'], predicate: (a: Action) => boolean = () => true): Action {
  const action = legalActions(game).find(a => a.type === type && predicate(a));
  assert.ok(action, `Missing legal ${type}: ${JSON.stringify(legalActions(game))}`); return action;
}

test('catalogue has 30 cards, correct families, copy limits and approved hybrid costs', () => {
  const deck = makeDeck(0); assert.equal(deck.length, 30);
  for (const [family, count] of [['body', 12], ['mind', 12], ['hybrid', 6]] as const) assert.equal(deck.filter(c => CARDS[c.id].family === family).length, count);
  assert.ok(Object.values(CARDS).every(c => c.copies <= 3));
  assert.deepEqual([CARDS.H01.matter, CARDS.H01.focus, CARDS.H02.matter, CARDS.H02.focus, CARDS.H03.matter, CARDS.H03.focus], [3, 1, 1, 2, 2, 2]);
});

test('equal initial hands and independent decks; first player draws only their own sixth card', () => {
  let game = createGame('hotseat', seeded());
  assert.equal(game.players[game.active].hand.length, 6); assert.equal(game.players[1 - game.active].hand.length, 5);
  assert.equal(game.players[0].health, 20); assert.equal(game.players[1].sanity, 20);
  assert.equal(game.players[0].matter + game.players[1].focus, 0);
  assert.notDeepEqual(game.players[0].deck.map(c => c.id), game.players[1].deck.map(c => c.id));
  for (const type of ['recharge', 'end', 'end', 'end', 'end', 'end', 'end'] as const) game = applyAction(game, choose(game, type), seeded());
  assert.equal(game.players[0].hand.length, 6); assert.equal(game.players[1].hand.length, 6);
});

test('recharge may exceed five; caps apply separately at cleanup; closed phases cannot reopen', () => {
  let game = fixture('recharge'); game.players[0].matter = 5; game.players[0].focus = 4;
  game = applyAction(game, choose(game, 'recharge', a => a.choice === 'matter'));
  assert.equal(game.players[0].matter, 7); assert.equal(game.phase, 'scrap');
  game = applyAction(game, choose(game, 'end')); assert.equal(game.phase, 'deploy');
  game = applyAction(game, choose(game, 'end')); assert.equal(game.phase, 'move');
  game = applyAction(game, choose(game, 'end')); assert.equal(game.phase, 'combat');
  game = applyAction(game, choose(game, 'end'));
  assert.equal(game.players[0].matter, 5); assert.equal(game.players[0].focus, 4);
});

test('invalid commands leave every byte of game state unchanged', () => {
  const game = fixture(); const before = JSON.stringify(game);
  assert.throws(() => applyAction(game, { type: 'move', unit: 'missing', cell: 77 }));
  assert.equal(JSON.stringify(game), before);
});

test('summons use own front; Psychic may use enemy front; only Charge acts immediately', () => {
  let game = fixture(); game.players[0].hand = [{ uid: 'a', id: 'C02' }, { uid: 'b', id: 'C03' }, { uid: 'p', id: 'H01' }];
  assert.ok(legalActions(game).filter(a => a.type === 'play' && a.card === 'a').every(a => a.cell! >= 6 && a.cell! < 12));
  assert.ok(legalActions(game).some(a => a.type === 'play' && a.card === 'p' && a.cell === 12));
  game = applyAction(game, choose(game, 'play', a => a.card === 'a'));
  game = applyAction(game, choose(game, 'play', a => a.card === 'b'));
  game = applyAction(game, choose(game, 'end'));
  assert.ok(!legalActions(game).some(a => a.unit === 'a')); assert.ok(legalActions(game).some(a => a.unit === 'b'));
});

test('healing, rear-space requirement, Reminiscence and spell grave destinations', () => {
  let game = fixture(); game.players[0].health = 19; game.players[0].hand = [{ uid: 'heal', id: 'C04' }];
  game = applyAction(game, choose(game, 'play'), () => { throw Error('Spell must not roll'); });
  assert.equal(game.players[0].health, 20); assert.equal(game.players[0].matter, 8); assert.equal(game.players[0].grave[0].uid, 'heal');
  game.players[0].hand = [{ uid: 'recall', id: 'M04' }]; game.players[0].grave.push({ uid: 'echo', id: 'M01' }, { uid: 'body', id: 'C02' });
  assert.ok(legalActions(game).filter(a => a.type === 'play').every(a => a.target === 'echo'));
  game = applyAction(game, choose(game, 'play')); assert.ok(game.players[0].hand.some(c => c.uid === 'echo'));
  game.players[0].hand = [{ uid: 'lucid', id: 'M03' }];
  for (let cell = 0; cell < 6; cell++) unit(game, 'C01', 0, cell);
  assert.ok(!legalActions(game).some(a => a.type === 'play'));
});

test('Projection deals fixed simultaneous 2+2, ignores column block, used spell cannot reincarnate', () => {
  let game = fixture(); game.players[0].hand = [{ uid: 'spell', id: 'H03' }]; const target = unit(game, 'C01', 1, 12);
  game = applyAction(game, choose(game, 'play', a => a.target === target.card.uid), () => { throw Error('No spell dice'); });
  assert.equal(game.units[0].damage, 2); assert.equal(game.players[1].sanity, 18);
  assert.ok(game.players[0].grave.some(c => c.uid === 'spell')); assert.equal(game.pending, undefined);
});

test('Scrap is once per own scrap phase and only exiles Body creatures', () => {
  let game = fixture('scrap'); game.players[0].grave = [{ uid: 'a', id: 'C01' }, { uid: 'b', id: 'C02' }, { uid: 's', id: 'C04' }, { uid: 'm', id: 'M01' }];
  assert.equal(legalActions(game).filter(a => a.type === 'scrap').length, 2);
  game = applyAction(game, choose(game, 'scrap')); assert.equal(game.players[0].matter, 11); assert.equal(game.players[0].exile.length, 1);
  assert.ok(!legalActions(game).some(a => a.type === 'scrap'));
});

test('MOV2 turns and traverses allies, never enemies or occupied destinations', () => {
  const game = fixture('move'); const mover = unit(game, 'C03', 0, 6); unit(game, 'C01', 0, 12);
  assert.ok(movementPaths(game, mover).some(p => p.join(',') === '12,13'));
  assert.ok(!movementPaths(game, mover).some(p => p.at(-1) === 12));
  game.units[1].owner = 1;
  assert.ok(!movementPaths(game, mover).some(p => p[0] === 12));
});

test('Astral bypasses paths but enemy rear requires entire enemy front empty', () => {
  const game = fixture('move'); const mover = unit(game, 'M01', 0, 6);
  assert.ok(movementPaths(game, mover).some(p => p[0] === 23));
  unit(game, 'C01', 0, 13);
  assert.ok(!movementPaths(game, mover).some(p => p[0] >= 18));
  assert.ok(movementPaths(game, mover).some(p => p[0] === 14));
});

test('one defender-selected opportunity for entire move, returns control, no spent normal attack', () => {
  let game = fixture('move'); const mover = unit(game, 'C03', 0, 7); const enemy = unit(game, 'C01', 1, 13); unit(game, 'C01', 1, 8);
  game = applyAction(game, choose(game, 'move', a => a.unit === mover.card.uid && a.cell === 6));
  assert.equal(decisionOwner(game), 1); assert.equal(game.pending?.kind, 'opportunity');
  assert.equal(legalActions(game).filter(a => a.type === 'opportunity').length, 2);
  game = applyAction(game, choose(game, 'opportunity', a => a.unit === enemy.card.uid), rolls(3));
  assert.equal(game.units.find(u => u.card.uid === mover.card.uid)!.damage, 1);
  assert.equal(game.units.find(u => u.card.uid === mover.card.uid)!.cell, 6);
  assert.equal(game.units.find(u => u.card.uid === enemy.card.uid)!.attacked, false);
  assert.equal(game.pending, undefined); assert.equal(decisionOwner(game), 0);
});

test('opportunity miss does no damage; lethal opportunity prevents displacement', () => {
  for (const die of [2, 6]) {
    let game = fixture('move'); const mover = unit(game, 'C03', 0, 6); mover.damage = 1; unit(game, 'C01', 1, 12);
    game = applyAction(game, choose(game, 'move', a => a.cell === 7));
    game = applyAction(game, choose(game, 'opportunity'), rolls(die));
    if (die === 2) assert.equal(game.units.find(u => u.card.uid === mover.card.uid)!.cell, 7);
    else assert.ok(!game.units.some(u => u.card.uid === mover.card.uid));
  }
});

test('Astral skips opportunity but bleeding triggers once before movement, not per cell', () => {
  let game = fixture('move'); const mover = unit(game, 'M02', 0, 6); mover.bleedOn = 2; unit(game, 'C01', 1, 12);
  game = applyAction(game, choose(game, 'move', a => a.cell === 0));
  const after = game.units.find(u => u.card.uid === mover.card.uid)!;
  assert.equal(game.pending, undefined); assert.equal(after.damage, 1); assert.equal(after.bleedOn, undefined); assert.equal(after.cell, 0);
});

test('mage blocking counts any defending creature in column; Mind ignores intermediates for unit targets', () => {
  const game = fixture('combat'); const physical = unit(game, 'C02', 0, 18); const mental = unit(game, 'M02', 0, 7);
  unit(game, 'C01', 1, 12); unit(game, 'C01', 1, 13); const far = unit(game, 'C01', 1, 19);
  assert.ok(!legalActions(game).some(a => a.unit === physical.card.uid && a.target === 'mage-1'));
  assert.ok(legalActions(game).some(a => a.unit === mental.card.uid && a.target === far.card.uid));
  assert.ok(!legalActions(game).some(a => a.unit === mental.card.uid && a.target === 'mage-1'));
});

test('equipment changes damage/effects only, never original reach or summon sickness', () => {
  const game = fixture('combat'); const body = unit(game, 'C02', 0, 6); body.equipment = { uid: 'eq', id: 'H02' };
  const target = unit(game, 'C01', 1, 12);
  const actions = legalActions(game).filter(a => a.unit === body.card.uid);
  assert.ok(actions.some(a => a.target === target.card.uid && a.attackType === 'mental'));
  assert.ok(!actions.some(a => a.target === 'mage-1'));
});

test('normal 1–2 deals ATK; no counterattack; physical 6 adds2 without a normal effect', () => {
  for (const die of [1, 6]) {
    let game = fixture('combat'); const attacker = unit(game, 'C02', 0, 6); const target = unit(game, 'C01', 1, 12);
    game = applyAction(game, choose(game, 'attack', a => a.unit === attacker.card.uid && a.target === target.card.uid), rolls(die));
    assert.equal(game.units.find(u => u.card.uid === target.card.uid)!.damage, die === 1 ? 2 : 4);
    assert.equal(game.units.find(u => u.card.uid === attacker.card.uid)!.damage, 0);
    assert.equal(game.pending, undefined); assert.ok(!legalActions(game).some(a => a.unit === attacker.card.uid));
  }
});

test('mental unit normal only Vertigo; mage normal Amnesia/Delirium; critical still discards', () => {
  let game = fixture('combat'); const attacker = unit(game, 'M01', 0, 6); const target = unit(game, 'C01', 1, 18);
  game = applyAction(game, choose(game, 'attack', a => a.unit === attacker.card.uid && a.target === target.card.uid), rolls(3));
  assert.deepEqual(legalActions(game).map(a => a.effect), ['vertigo']);
  game = applyAction(game, choose(game, 'effect')); assert.equal(game.units.find(u => u.card.uid === target.card.uid)!.stunUntil, 3);
  game = fixture('combat'); const mind = unit(game, 'M01', 0, 6); game.players[1].hand = [{ uid: 'a', id: 'H01' }, { uid: 'b', id: 'H03' }, { uid: 'c', id: 'C01' }];
  game = applyAction(game, choose(game, 'attack', a => a.unit === mind.card.uid && a.target === 'mage-1'), rolls(6, 1));
  assert.equal(game.players[1].hand.length, 2); assert.ok(!game.players[1].hand.some(c => c.uid === 'a'));
});

test('Delirium refreshes to2, ticks only owner starts, and fatigue can end before recharge', () => {
  let game = fixture('combat'); const attacker = unit(game, 'M01', 0, 6); game.players[1].delirium = 1;
  game = applyAction(game, choose(game, 'attack', a => a.unit === attacker.card.uid && a.target === 'mage-1'), rolls(4));
  game = applyAction(game, choose(game, 'effect', a => a.effect === 'delirium')); assert.equal(game.players[1].delirium, 2);
  game.players[1].sanity = 3;
  game = applyAction(game, choose(game, 'end')); game = applyAction(game, choose(game, 'end')); assert.equal(game.phase, 'end-turn'); game = applyAction(game, choose(game, 'end')); assert.equal(game.players[1].sanity, 0); assert.equal(game.phase, 'finished'); assert.equal(game.winner, 0);
});

test('Hendidura preserves damage, stacks and can destroy; push is forced without opportunity', () => {
  let game = fixture('combat'); const attacker = unit(game, 'C01', 0, 6); const target = unit(game, 'C01', 1, 12); target.damage = 3;
  game = applyAction(game, choose(game, 'attack', a => a.unit === attacker.card.uid && a.target === target.card.uid), rolls(3));
  game = applyAction(game, choose(game, 'effect', a => a.effect === 'rend'));
  assert.ok(!game.units.some(u => u.card.uid === target.card.uid)); assert.ok(game.players[1].grave.some(c => c.uid === target.card.uid));
  game = fixture('combat'); const a = unit(game, 'C01', 0, 6); const b = unit(game, 'C01', 1, 12);
  game = applyAction(game, choose(game, 'attack', x => x.unit === a.card.uid && x.target === b.card.uid), rolls(5));
  game = applyAction(game, choose(game, 'effect', x => x.effect === 'push'));
  assert.equal(game.units.find(u => u.card.uid === b.card.uid)!.cell, 18); assert.equal(game.pending, undefined);
});

test('Hybrid destruction offers off-turn reincarnation, preserves deck order, resets zone effects', () => {
  let game = fixture('combat'); const attacker = unit(game, 'C02', 0, 6); const target = unit(game, 'H01', 1, 12); target.damage = 1; target.resPenalty = 1;
  game.players[1].deck = [{ uid: 'd1', id: 'C01' }, { uid: 'd2', id: 'M01' }, { uid: 'd3', id: 'C02' }];
  game = applyAction(game, choose(game, 'attack', a => a.unit === attacker.card.uid && a.target === target.card.uid), rolls(1));
  assert.equal(game.pending?.kind, 'reincarnate'); assert.equal(decisionOwner(game), 1);
  game = applyAction(game, choose(game, 'reincarnate', a => a.choice === 'yes'), () => 0);
  assert.deepEqual(game.players[1].deck.map(c => c.uid), ['d1', target.card.uid, 'd2', 'd3']);
  assert.equal(game.players[1].matter, 9); assert.equal(game.players[1].focus, 9);
  assert.equal(makeUnit(target.card, 1, 12, 2).resPenalty, 0); assert.equal(decisionOwner(game), 0);
});

test('carrier and equipment destruction resolve individually; used Projection never queues return', () => {
  let game = fixture('combat'); const attacker = unit(game, 'C02', 0, 6); const target = unit(game, 'H01', 1, 12); target.damage = 2; target.equipment = { uid: 'equipment', id: 'H02' };
  game = applyAction(game, choose(game, 'attack', a => a.unit === attacker.card.uid && a.target === target.card.uid), rolls(1));
  game = applyAction(game, choose(game, 'reincarnate', a => a.choice === 'no'));
  assert.equal(game.pending?.kind, 'reincarnate');
  game = applyAction(game, choose(game, 'reincarnate', a => a.choice === 'yes'), () => 0);
  assert.equal(game.pending, undefined); assert.ok(game.players[1].grave.some(c => c.uid === target.card.uid)); assert.equal(game.players[1].deck[0].uid, 'equipment');
});

test('cleanup forces chosen discards to7 and expires owner statuses without early expiry', () => {
  let game = fixture('combat'); const creature = unit(game, 'C01', 0, 6); creature.stunUntil = 2; creature.bleedOn = 2;
  game.players[0].hand = makeDeck(0).slice(0, 9);
  game = applyAction(game, choose(game, 'end')); assert.equal(game.phase, 'discard');
  assert.equal(game.units[0].stunUntil, undefined); assert.equal(game.units[0].bleedOn, undefined);
  game = applyAction(game, choose(game, 'discard')); game = applyAction(game, choose(game, 'discard'));
  assert.equal(game.players[0].hand.length, 7); assert.equal(game.active, 0);
  game = applyAction(game, choose(game, 'end')); assert.equal(game.phase, 'end-turn'); assert.equal(game.active, 0);
  game = applyAction(game, choose(game, 'end')); assert.equal(game.active, 1);
});

test('simultaneous defeat compares other bar, then rerolls both D6 until unequal', () => {
  const game = fixture(); game.players[0].health = 0; game.players[0].sanity = 14; game.players[1].sanity = 0; game.players[1].health = 15;
  checkVictory(game, () => { throw Error('No dice on unequal remaining bars'); }); assert.equal(game.winner, 1);
  const tied = fixture(); tied.players[0].health = 0; tied.players[0].sanity = 14; tied.players[1].sanity = 0; tied.players[1].health = 14;
  checkVictory(tied, rolls(3, 3, 1, 6)); assert.equal(tied.winner, 1); assert.equal(tied.phase, 'finished'); assert.deepEqual(legalActions(tied), []);
});
