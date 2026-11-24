import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyAction, createGame, legalActions, makeUnit } from './engine.ts';
import type { Action, Game, Phase } from './engine.ts';
import { chooseBotAction, mediumObservation } from './bots.ts';
import { chooseMediumAction } from './bots/medium.ts';

function position(phase: Phase): Game {
  const game = createGame('bot');
  game.active = 0; game.phase = phase; game.units = []; game.pending = undefined;
  game.players[0].matter = 5; game.players[0].focus = 5; game.players[0].turns = 3;
  game.players[0].hand = [];
  return game;
}

function count(game: Game, matches: (action: Action) => boolean): number {
  return Array.from({ length: 1000 }, (_, i) => chooseBotAction(game, 'medium', () => (i + 0.5) / 1000))
    .filter(action => action && matches(action)).length;
}

test('Medium recharge favors resources that unlock useful known cards, without becoming deterministic', () => {
  const game = position('recharge');
  game.players[0].matter = 1; game.players[0].focus = 0;
  game.players[0].hand = [{ uid: 'charge', id: 'C03' }];
  const matter = count(game, action => action.choice === 'matter');
  const focus = count(game, action => action.choice === 'focus');
  assert.ok(matter > focus * 2);
  assert.ok(focus > 0 && matter < 1000);
});

test('Medium favors useful deployment over full-bar healing and does not multiply card weight by variants', () => {
  const game = position('deploy');
  game.players[0].health = 20;
  game.players[0].hand = [{ uid: 'creature', id: 'C01' }, { uid: 'healing', id: 'C04' }];
  assert.ok(count(game, a => a.card === 'creature') > count(game, a => a.card === 'healing') * 2);
  assert.ok(count(game, a => a.card === 'healing') > 0);
  const observation = mediumObservation(game);
  const duplicated = structuredClone(observation);
  const variants = duplicated.actions as Action[];
  variants.push(...variants.filter(action => action.card === 'healing'));
  for (const value of [0.01, 0.1, 0.3, 0.5, 0.8, 0.99]) {
    assert.equal(chooseMediumAction(observation, () => value)?.card, chooseMediumAction(duplicated, () => value)?.card);
  }
});

test('Medium scrap favors funding an immediately useful deployment over passing', () => {
  const game = position('scrap');
  game.players[0].matter = 1;
  game.players[0].hand = [{ uid: 'creature', id: 'C01' }];
  game.players[0].grave = [{ uid: 'scrap', id: 'C02' }];
  assert.ok(count(game, a => a.type === 'scrap') > count(game, a => a.type === 'end'));
});

test('Medium moves toward immediate attack access and avoids lethal bleeding', () => {
  const game = position('move');
  const mover = makeUnit({ uid: 'mover', id: 'C02' }, 0, 6, 0);
  game.units = [mover, makeUnit({ uid: 'enemy', id: 'C01' }, 1, 13, 0)];
  assert.ok(count(game, a => a.cell === 7) > count(game, a => a.cell === 0));
  mover.damage = 2; mover.bleedOn = game.players[0].turns;
  assert.ok(count(game, a => a.type === 'end') > count(game, a => a.type === 'move'));
});

test('Medium combat favors removal and the equipped attack type that threatens the weaker Mage bar', () => {
  const game = position('combat');
  game.units = [makeUnit({ uid: 'attacker', id: 'C02' }, 0, 7, 0),
    makeUnit({ uid: 'healthy', id: 'C01' }, 1, 6, 0), makeUnit({ uid: 'wounded', id: 'C01' }, 1, 13, 0)];
  game.units[2].damage = 4;
  assert.ok(count(game, a => a.target === 'wounded') > count(game, a => a.target === 'healthy'));
  const attacker = makeUnit({ uid: 'equipped', id: 'M01' }, 0, 7, 0);
  attacker.equipment = { uid: 'equipment', id: 'H02' };
  game.units = [attacker]; game.players[1].health = 1; game.players[1].sanity = 20;
  assert.ok(count(game, a => a.attackType === 'physical') > count(game, a => a.attackType === 'mental'));
});

test('Medium values effects, discards and optional off-turn reincarnation using the deciding owner', () => {
  const game = position('combat');
  const target = makeUnit({ uid: 'target', id: 'C01' }, 1, 12, 0);
  target.damage = 4; game.units = [target];
  game.pending = { kind: 'effect', owner: 0, target: 'target', attackType: 'physical' };
  assert.ok(count(game, a => a.effect === 'rend') > count(game, a => a.effect === 'bleed'));
  game.pending = undefined; game.phase = 'discard'; game.players[0].health = 20;
  game.players[0].hand = [{ uid: 'keep', id: 'C03' }, ...Array.from({ length: 7 }, (_, i) => ({ uid: `heal-${i}`, id: 'C04' as const }))];
  assert.ok(count(game, a => a.card === 'heal-0') > count(game, a => a.card === 'keep'));
  game.pending = { kind: 'reincarnate', owner: 1, card: { uid: 'public-hybrid', id: 'H01' } };
  game.players[1].matter = 5; game.players[1].focus = 5;
  const observation = mediumObservation(game);
  assert.equal(observation.owner, 1);
  assert.deepEqual(observation.hand, game.players[1].hand);
  assert.ok(count(game, a => a.choice === 'yes') > count(game, a => a.choice === 'no'));
});

test('Medium observations are explicit detached whitelists invariant under changes to unknown information', () => {
  const references = (value: unknown): Set<object> => {
    const result = new Set<object>();
    const visit = (item: unknown) => {
      if (item && typeof item === 'object' && !result.has(item)) {
        result.add(item);
        Object.values(item).forEach(visit);
      }
    };
    visit(value);
    return result;
  };
  for (const owner of [0, 1] as const) {
    for (const reacting of [false, true]) {
    const game = position('deploy'); game.active = reacting ? owner === 0 ? 1 : 0 : owner;
    if (reacting) game.pending = { kind: 'reincarnate', owner, card: { uid: 'public-hybrid', id: 'H01' } };
    game.players[owner].hand = [{ uid: 'known-hand', id: 'C01' }];
    game.units = [makeUnit({ uid: 'public-unit', id: 'M01' }, owner, 6, 0)];
    const other = owner === 0 ? 1 : 0;
    const hidden = structuredClone(game);
    hidden.players[other].hand = hidden.players[other].hand.map((_, i) => ({ uid: `secret-${i}`, id: 'H03' }));
    for (const player of hidden.players) {
      player.deck.reverse();
      for (const card of player.deck) card.id = 'H03';
    }
    hidden.log = [{ text: 'secret-history' }]; hidden.rolls = [{ label: 'secret-roll', values: [6] }];
    Object.assign(hidden.units[0], { privateField: 'secret-unit-field' });
    Object.assign(hidden.players[owner], { privateField: 'secret-player-field' });
    assert.deepEqual(mediumObservation(game), mediumObservation(hidden));
    for (const value of [0, 0.2, 0.5, 0.99]) {
      assert.deepEqual(chooseBotAction(game, 'medium', () => value), chooseBotAction(hidden, 'medium', () => value));
    }
    const before = JSON.stringify(game);
    const observation = mediumObservation(game);
    assert.equal(observation.owner, owner);
    const originalReferences = references(game);
    for (const reference of references(observation)) assert.equal(originalReferences.has(reference), false);
    observation.hand[0].id = 'H03'; observation.units[0].cell = 23;
    assert.equal(JSON.stringify(game), before);
    assert.ok(!JSON.stringify(mediumObservation(hidden)).includes('secret-'));
    }
  }
});

test('seeded Medium matches terminate using legal actions and preserve the input game', () => {
  for (const seed of [2, 7, 19]) {
    let value = seed;
    const rng = () => (value = (Math.imul(value, 1664525) + 1013904223) >>> 0) / 4294967296;
    let game = createGame('bot', rng);
    let steps = 0;
    while (game.phase !== 'finished' && steps++ < 10000) {
      const before = JSON.stringify(game);
      const action = chooseBotAction(game, 'medium', rng)!;
      assert.ok(legalActions(game).some(candidate => JSON.stringify(candidate) === JSON.stringify(action)));
      const next = applyAction(game, action, rng);
      assert.equal(JSON.stringify(game), before);
      game = next;
    }
    assert.equal(game.phase, 'finished');
    assert.equal(chooseBotAction(game, 'medium', rng), undefined);
  }
});
