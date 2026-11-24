import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { applyAction, checkVictory, createGame, decisionOwner, legalActions, makeUnit } from './engine.ts';
import type { Action, Game, Phase, Owner } from './engine.ts';
import type { CardId } from './cards.ts';
import { nextViewer, privateHandOwner } from './session.ts';

// These independent probes were adopted after verification; they are not historical RED evidence.
function fixture(phase: Phase = 'deploy'): Game {
  let seed = 1847;
  const rng = () => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 2 ** 32);
  const game = createGame('hotseat', rng);
  game.active = 0; game.phase = phase; game.units = []; game.pending = undefined;
  for (const player of game.players) { player.turns = 2; player.matter = 5; player.focus = 5; }
  return game;
}

function put(game: Game, id: CardId, owner: Owner, cell: number) {
  const unit = makeUnit({ id, uid: `${owner}-${id}` }, owner, cell, 0);
  game.units.push(unit);
  return unit;
}

function available(game: Game, predicate: (action: Action) => boolean) {
  const action = legalActions(game).find(predicate);
  assert.ok(action);
  return action;
}

test('independent rejection probes preserve the state hash and consume no RNG', () => {
  const phases: Phase[] = ['recharge', 'deploy', 'move', 'combat', 'discard', 'finished'];
  const invalid: Action[] = [
    { type: 'recharge', choice: 'garbage' },
    { type: 'play', card: 'missing', cell: -1 },
    { type: 'move', unit: 'missing', cell: 24, path: [24] },
    { type: 'attack', unit: 'missing', target: 'mage-1', attackType: 'mental' },
    { type: 'end', choice: 'ignored' },
  ];
  const digest = (game: Game) => createHash('sha256').update(JSON.stringify(game)).digest('hex');
  for (const phase of phases) for (const action of invalid) {
    const game = fixture(phase);
    const before = digest(game);
    let calls = 0;
    assert.throws(() => applyAction(game, action, () => { calls++; return 0; }), { message: 'Acción no disponible en este momento.' });
    assert.equal(digest(game), before);
    assert.equal(calls, 0);
  }
});

test('independent opportunity probe returns the phase and hides both handoff directions', () => {
  let game = fixture('move');
  put(game, 'C03', 0, 7); put(game, 'C02', 1, 13);
  game = applyAction(game, available(game, action => action.type === 'move' && action.cell === 9));
  assert.equal(decisionOwner(game), 1);
  assert.equal(nextViewer(game, 0), undefined);
  assert.equal(privateHandOwner(game, 0), undefined);
  assert.equal(privateHandOwner(game, undefined), undefined);
  game = applyAction(game, available(game, action => action.type === 'opportunity'), () => 0);
  assert.equal(game.phase, 'move'); assert.equal(decisionOwner(game), 0);
  assert.equal(nextViewer(game, 1), undefined);
  assert.equal(game.units[0].cell, 9); assert.equal(game.units[0].damage, 0);
  assert.equal(game.units[1].attacked, false);
});

test('independent simultaneous-defeat probe handles equal positive and zero remaining bars', () => {
  let game = fixture();
  game.players[0].health = 0; game.players[0].sanity = 14;
  game.players[1].health = 15; game.players[1].sanity = 0;
  assert.equal(checkVictory(game), true); assert.equal(game.winner, 1);
  for (const remaining of [0, 14]) {
    game = fixture();
    for (const player of game.players) { player.health = 0; player.sanity = remaining; }
    const rolls = [0, 0, 0.5, 0.5, 0, 0.99];
    let calls = 0;
    checkVictory(game, () => rolls[calls++]);
    assert.equal(calls, 6); assert.equal(game.winner, 1);
  }
});

test('independent reincarnation probes cover small decks, every insertion slot and separate payments', () => {
  for (const size of [0, 1, 2, 5]) {
    const slots = Math.min(3, size + 1);
    for (let slot = 0; slot < slots; slot++) {
      let game = fixture('combat');
      game.players[1].deck = Array.from({ length: size }, (_, index) => ({ id: 'C01' as const, uid: `deck-${index}` }));
      const original = game.players[1].deck.map(card => card.uid);
      put(game, 'C02', 0, 6);
      const target = put(game, 'H01', 1, 12);
      target.damage = 1; target.equipment = { id: 'H02', uid: 'equipment' };
      game = applyAction(game, available(game, action => action.type === 'attack'), () => 0);
      if (game.pending?.kind !== 'reincarnate') assert.fail('Missing carrier reaction');
      assert.equal(game.pending.card.id, 'H01');
      game = applyAction(game, { type: 'reincarnate', choice: 'yes' }, () => (slot + 0.25) / slots);
      assert.equal(game.players[1].deck.findIndex(card => card.id === 'H01'), size + 1 - slots + slot);
      assert.deepEqual(game.players[1].deck.filter(card => card.id !== 'H01').map(card => card.uid), original);
      if (game.pending?.kind !== 'reincarnate') assert.fail('Missing equipment reaction');
      assert.equal(game.pending.card.id, 'H02');
      game = applyAction(game, { type: 'reincarnate', choice: 'yes' }, () => 0);
      assert.deepEqual([game.players[1].matter, game.players[1].focus], [3, 3]);
      assert.equal(game.pending, undefined); assert.equal(game.active, 0); assert.equal(game.phase, 'combat');
    }
  }
});
