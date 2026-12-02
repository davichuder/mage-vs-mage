import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, legalActions, applyAction, makeUnit } from './engine.ts';
import { makeDeck } from './cards.ts';
import type { CardId } from './cards.ts';

function combat(attacker: CardId, mage = false) {
  let n = 0;
  const game = createGame('hotseat', () => n++ % 2 ? 0 : 0.9, undefined, [attacker, 'C01', 'C01']);
  game.active = 0;
  game.phase = 'combat';
  game.players[0].turns = game.players[1].turns = 2;
  game.units = [makeUnit({ id: attacker, uid: 'attacker' }, 0, mage ? 18 : 6, 0)];
  if (!mage) game.units.push(makeUnit({ id: 'C01', uid: 'target' }, 1, 12, 0));
  return game;
}

test('printed familiar effects offer only their own legal selection on rolls 4 and 5', () => {
  const cases = [['N05', 'push'], ['N12', 'bleed'], ['N03', 'rend'], ['N30', 'vertigo'], ['N27', 'amnesia'], ['N32', 'delirium']] as const;
  for (const [card, effect] of cases) {
    const mage = effect === 'amnesia' || effect === 'delirium';
    for (const roll of [3, 4, 5, 6]) {
      const game = combat(card, mage);
      const target = mage ? 'mage-1' : 'target';
      const attack = legalActions(game).find(item => item.type === 'attack' && item.target === target);
      assert.ok(attack, `${card} has a legal attack`);
      const result = applyAction(game, attack, () => (roll - 1) / 6);
      const choices = legalActions(result).filter(item => item.type === 'effect');
      assert.deepEqual(choices.map(item => item.effect), roll === 4 || roll === 5 ? [effect] : [], `${effect} roll ${roll}`);
      if (roll !== 4) continue;
      const next = applyAction(result, choices[0], () => 0);
      const victim = next.units.find(unit => unit.card.uid === 'target');
      if (effect === 'push') assert.equal(victim?.cell, 18);
      if (effect === 'bleed') assert.equal(victim?.bleedOn, 3);
      if (effect === 'rend') assert.equal(victim?.resPenalty, 1);
      if (effect === 'vertigo') assert.equal(victim?.stunUntil, 3);
      if (effect === 'amnesia') assert.equal(next.players[1].hand.length, game.players[1].hand.length - 1);
      if (effect === 'delirium') assert.equal(next.players[1].delirium, 2);
    }
  }
});

test('explicit recipes accept implemented familiar effects without changing legacy roll 3 choices', () => {
  assert.equal(makeDeck(0, ['N03'])[0].id, 'N03');
  let n = 0;
  const game = createGame('hotseat', () => n++ % 2 ? 0 : 0.9);
  game.active = 0; game.phase = 'combat';
  game.players[0].turns = game.players[1].turns = 2;
  game.units = [makeUnit({ id: 'C01', uid: 'attacker' }, 0, 6, 0), makeUnit({ id: 'C01', uid: 'target' }, 1, 12, 0)];
  const attack = legalActions(game).find(action => action.type === 'attack' && action.target === 'target')!;
  const result = applyAction(game, attack, () => 2 / 6);
  assert.deepEqual(legalActions(result).map(action => action.effect), ['push', 'bleed', 'rend']);
});

test('blocked printed Push and empty-hand Amnesia do not offer a legacy fallback', () => {
  for (const id of ['N05', 'N27'] as const) {
    const mage = id === 'N27';
    const game = combat(id, mage);
    if (mage) game.players[1].hand = [];
    else game.units.push(makeUnit({ id: 'C01', uid: 'blocker' }, 1, 18, 0));
    const attack = legalActions(game).find(action => action.type === 'attack' && action.target === (mage ? 'mage-1' : 'target'));
    assert.ok(attack);
    const next = applyAction(game, attack, () => 0.55);
    assert.equal(next.pending, undefined);
    assert.ok(!legalActions(next).some(action => action.type === 'effect'));
  }
});
