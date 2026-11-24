import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, applyAction, legalActions, decisionOwner } from './engine.ts';
import { automaticAction, chooseRandomAction, privateHandOwner, nextViewer } from './session.ts';
import type { Game } from './engine.ts';

test('hotseat hides hands at setup and on both sides of an off-turn reaction', () => {
  const game = createGame('hotseat');
  assert.equal(privateHandOwner(game, undefined), undefined);
  assert.equal(privateHandOwner(game, game.active), game.active);
  const oldOwner = game.active;
  game.pending = { kind: 'reincarnate', owner: oldOwner === 0 ? 1 : 0, card: { uid: 'hybrid', id: 'H01' } };
  assert.equal(nextViewer(game, oldOwner), undefined);
  assert.equal(privateHandOwner(game, oldOwner), undefined);
  const reactor = decisionOwner(game);
  assert.equal(privateHandOwner(game, reactor), reactor);
  game.pending = undefined;
  assert.equal(nextViewer(game, reactor), undefined);
});

test('solo never reveals bot hand, even while the bot makes a reaction', () => {
  const game = createGame('bot');
  game.active = 1;
  assert.equal(privateHandOwner(game, 0), 0);
  assert.equal(privateHandOwner(game, 1), undefined);
  assert.equal(nextViewer(game, 0), 0);
});

test('random bot retains uniform mandatory recharge choices', () => {
  const game = createGame('bot');
  const actions = legalActions(game);
  for (let i = 0; i < actions.length; i++) assert.deepEqual(chooseRandomAction(game, () => (i + 0.5) / actions.length), actions[i]);
});

test('automaticAction leaves effect and optional decisions to the presentation', () => {
  const game = createGame('bot');
  game.active = 0;
  game.pending = { kind: 'effect', owner: 0, target: 'mage-1', attackType: 'mental' };
  game.players[1].hand = [];
  assert.equal(automaticAction(game), undefined);
  game.players[1].hand = [{ uid: 'choice', id: 'C01' }];
  assert.equal(automaticAction(game), undefined);
  game.pending = { kind: 'reincarnate', owner: 0, card: { uid: 'hybrid', id: 'H01' } };
  assert.equal(automaticAction(game), undefined);
});

function allCards(game: Game): string[] {
  return [
    ...game.players.flatMap(p => [...p.hand, ...p.deck, ...p.grave, ...p.exile]),
    ...game.units.flatMap(u => u.equipment ? [u.card, u.equipment] : [u.card]),
    ...game.reincarnations.map(item => item.card),
    ...(game.pending?.kind === 'reincarnate' ? [game.pending.card] : []),
  ].map(card => card.uid).sort();
}

test('ten seeded full random matches terminate, conserve all60 cards and preserve input state', () => {
  for (let seed = 1; seed <= 10; seed++) {
    let value = seed;
    const rng = () => { value = (Math.imul(value, 1664525) + 1013904223) >>> 0; return value / 4294967296; };
    let game = createGame('bot', rng);
    const originalCards = allCards(game);
    let steps = 0;
    while (game.phase !== 'finished' && steps++ < 10000) {
      const action = chooseRandomAction(game, rng);
      assert.ok(action, 'A live match must have a legal mandatory choice or phase exit');
      const before = JSON.stringify(game);
      const next = applyAction(game, action, rng);
      assert.equal(JSON.stringify(game), before, 'Valid transitions must not mutate input');
      game = next;
      assert.deepEqual(allCards(game), originalCards, 'No duplicated or lost card, including pending reactions');
      assert.ok(game.players.every(p => p.matter >= 0 && p.focus >= 0));
      assert.equal(new Set(game.units.map(u => u.cell)).size, game.units.length);
    }
    assert.equal(game.phase, 'finished', `Seed ${seed} did not terminate`);
    assert.ok(game.winner === 0 || game.winner === 1);
    assert.equal(chooseRandomAction(game, rng), undefined);
  }
});
