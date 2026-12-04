import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createGame, applyAction, legalActions, makeUnit } from './engine.ts';
import type { Action, Game } from './engine.ts';
import { chooseRandomAction, automaticAction } from './session.ts';

const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

function fresh(mode: Game['mode'] = 'hotseat'): Game {
  let seed = 718;
  const game = createGame(mode, () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296));
  game.active = 0;
  return game;
}

function rejected(game: Game, action: Action): void {
  const before = hash(game);
  let calls = 0;
  assert.throws(() => applyAction(game, action, () => {
    calls++;
    return 0.2;
  }), { message: 'Acción no disponible en este momento.' });
  assert.equal(hash(game), before);
  assert.equal(calls, 0);
}

test('independent S1/S2: Scrap funding and cleanup are separate immutable boundaries in both modes', () => {
  for (const mode of ['hotseat', 'bot'] as const) {
    let game = fresh(mode);
    game.players[0].matter = 1;
    game.players[0].grave = [
      { uid: 'body', id: 'C01' },
      { uid: 'mind', id: 'M01' },
      { uid: 'spell', id: 'C04' },
    ];
    rejected(game, { type: 'scrap', card: 'body' });
    game = applyAction(game, { type: 'recharge', choice: 'focus' });
    assert.equal(game.phase, 'scrap');
    rejected(game, { type: 'scrap', card: 'mind' });
    rejected(game, { type: 'scrap', card: 'spell' });
    game = applyAction(game, { type: 'scrap', card: 'body' });
    assert.equal(game.players[0].matter, 2);
    assert.equal(game.players[0].exile.at(-1)?.uid, 'body');
    rejected(game, { type: 'scrap', card: 'body' });
    game = applyAction(game, { type: 'end' });
    assert.equal(game.phase, 'deploy');
    rejected(game, { type: 'scrap', card: 'body' });
    game.players[0].hand = [{ uid: 'funded', id: 'C01' }];
    game = applyAction(game, legalActions(game).find(action => action.card === 'funded')!);
    assert.equal(game.players[0].matter, 0);
    for (const phase of ['move', 'combat']) {
      game = applyAction(game, { type: 'end' });
      assert.equal(game.phase, phase);
    }
    game.players[0].hand.push(...game.players[0].deck.splice(0, 9));
    game.players[0].matter = 8;
    game.players[0].focus = 6;
    const unit = makeUnit({ uid: 'status', id: 'C01' }, 0, 7, 0);
    unit.stunUntil = game.players[0].turns;
    unit.bleedOn = game.players[0].turns;
    game.units = [unit];
    game.players[1].delirium = 2;
    const turn = game.turn;
    const deck = game.players[1].deck.length;
    const sanity = game.players[1].sanity;
    game = applyAction(game, { type: 'end' }, () => { throw Error('unexpected RNG'); });
    assert.equal(game.phase, 'discard');
    assert.equal(game.players[0].matter, 5);
    assert.equal(game.players[0].focus, 5);
    assert.equal(game.units[0].stunUntil, undefined);
    assert.equal(game.units[0].bleedOn, undefined);
    while (game.players[0].hand.length > 7) {
      rejected(game, { type: 'end' });
      game = applyAction(game, legalActions(game)[0], () => { throw Error('discard RNG'); });
      assert.equal(game.active, 0);
      assert.equal(game.turn, turn);
      assert.equal(game.players[1].deck.length, deck);
      assert.equal(game.players[1].sanity, sanity);
    }
    assert.deepEqual(legalActions(game), [{ type: 'end' }]);
    assert.deepEqual(automaticAction(game), { type: 'end' });
    game = applyAction(game, { type: 'end' }, () => { throw Error('cleanup RNG'); });
    assert.equal(game.phase, 'end-turn');
    assert.equal(game.active, 0);
    assert.equal(automaticAction(game), undefined);
    game.players[0].matter = 6;
    game.units[0].stunUntil = game.players[0].turns;
    game = applyAction(game, { type: 'end' }, () => { throw Error('end RNG'); });
    assert.equal(game.active, 1);
    assert.equal(game.turn, turn + 1);
    assert.equal(game.players[1].deck.length, deck - 1);
    assert.equal(game.players[1].sanity, sanity - 2);
    assert.equal(game.players[1].delirium, 1);
    assert.equal(game.players[0].matter, 6);
    assert.notEqual(game.units[0].stunUntil, undefined);
  }
});

test('independent S4-S10: every bucket midpoint, variant, order and resource recalculation', () => {
  const game = fresh('bot');
  assert.deepEqual([1, 3, 5].map(index => chooseRandomAction(game, () => index / 6)?.choice), ['matter', 'focus', 'both']);
  game.phase = 'scrap';
  game.players[0].grave = [
    { uid: 'a', id: 'C01' }, { uid: 'b', id: 'C02' }, { uid: 'bad', id: 'M01' },
  ];
  assert.deepEqual([1, 3, 5].map(index => chooseRandomAction(game, () => index / 6)?.card ?? 'end'), ['end', 'a', 'b']);
  game.phase = 'deploy';
  game.players[0].matter = 5;
  game.players[0].focus = 5;
  game.players[0].hand = [{ uid: 'body', id: 'C01' }, { uid: 'hybrid', id: 'H01' }];
  for (const reverse of [false, true]) {
    if (reverse) game.players[0].hand.reverse();
    const cards = ['end', ...game.players[0].hand.map(card => card.uid)];
    for (let bucket = 0; bucket < 3; bucket++) {
      const variants = bucket ? legalActions(game).filter(action => action.card === cards[bucket]) : [{ type: 'end' }];
      for (let variant = 0; variant < variants.length; variant++) {
        let calls = 0;
        assert.deepEqual(chooseRandomAction(game, () => calls++ ? (variant + 0.5) / variants.length : (bucket + 0.5) / 3), variants[variant]);
      }
    }
  }
  game.players[0].matter = 2;
  game.players[0].focus = 0;
  game.players[0].hand = [0, 1, 2, 3].map(index => ({ uid: 'heal' + index, id: 'C04' as const }));
  assert.equal(new Set([0.1, 0.3, 0.5, 0.7, 0.9].map(value => chooseRandomAction(game, () => value)?.card ?? 'end')).size, 5);
  const spent = applyAction(game, chooseRandomAction(game, () => 0.3)!);
  assert.deepEqual(legalActions(spent), [{ type: 'end' }]);
  game.players[0].focus = 4;
  game.players[0].hand = [{ uid: 'recall', id: 'M04' }];
  game.players[0].grave = [{ uid: 'returned', id: 'M01' }];
  const recalled = applyAction(game, legalActions(game).find(action => action.card === 'recall')!);
  assert.equal(chooseRandomAction(recalled, () => 0.75)?.card, 'returned');
  game.phase = 'move';
  game.units = [makeUnit({ uid: 'mover', id: 'C03' }, 0, 6, 0)];
  const moves = legalActions(game);
  for (let index = 0; index < moves.length; index++) {
    assert.deepEqual(chooseRandomAction(game, () => (index + 0.5) / moves.length), moves[index]);
  }
  const moved = applyAction(game, moves[1]);
  assert.ok(legalActions(moved).every(action => action.type !== 'move'));
  game.phase = 'combat';
  game.players[0].turns = 2;
  const equipped = makeUnit({ uid: 'equipped', id: 'M01' }, 0, 6, 0);
  equipped.equipment = { uid: 'eq', id: 'H02' };
  game.units = [equipped, makeUnit({ uid: 'plain', id: 'M01' }, 0, 7, 0)];
  assert.deepEqual([1, 3, 5].map(index => chooseRandomAction(game, () => index / 6)?.unit ?? 'end'), ['end', 'equipped', 'plain']);
  for (const [value, kind] of [[0.25, 'physical'], [0.75, 'mental']] as const) {
    let calls = 0;
    assert.equal(chooseRandomAction(game, () => calls++ ? value : 0.5)?.attackType, kind);
  }
  const attacked = applyAction(game, legalActions(game).find(action => action.unit === 'equipped')!, () => 0);
  assert.ok(legalActions(attacked).every(action => action.unit !== 'equipped'));
  game.pending = { kind: 'effect', owner: 0, target: 'mage-1', attackType: 'mental' };
  const mandatory = legalActions(game);
  for (let index = 0; index < mandatory.length; index++) {
    assert.deepEqual(chooseRandomAction(game, () => (index + 0.5) / mandatory.length), mandatory[index]);
  }
});
