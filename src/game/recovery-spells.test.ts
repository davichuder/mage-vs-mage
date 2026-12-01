import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyAction, createGame, legalActions } from './engine.ts';
import { BOT_DIFFICULTIES, chooseBotAction, mediumObservation } from './bots.ts';
import { hardExpected, hardModel } from './bots/hard.ts';
import type { CardId, CardInstance } from './cards.ts';

function setup(id: CardId, owner: 0 | 1 = 0) {
  let n = 0;
  const game = createGame('hotseat', () => n++ % 2 ? 0 : 0.9, undefined, [id]);
  game.active = owner; game.phase = 'deploy';
  for (const player of game.players) {
    Object.assign(player, { hand: [], deck: [], grave: [], matter: 10, focus: 10, turns: 1 });
  }
  game.players[owner].hand = [{ uid: 'cast', id }];
  return game;
}

function cast(game: ReturnType<typeof setup>, target?: string, rng = () => 0) {
  const action = legalActions(game).find(a => a.type === 'play' && a.card === 'cast' && a.target === target);
  assert.ok(action, `missing cast target ${target}`);
  return applyAction(game, action, rng);
}

test('legacy healing and balance use capped lower or tied bars, including full health', () => {
  for (const [id, health, sanity, expected] of [
    ['C04', 19, 10, [20, 10]], ['M03', 10, 19, [10, 20]],
    ['S03', 18, 19, [20, 19]], ['S03', 19, 18, [19, 20]],
    ['S03', 19, 19, [20, 20]], ['S03', 20, 20, [20, 20]],
  ] as const) {
    const game = setup(id); Object.assign(game.players[0], { health, sanity });
    const next = cast(game);
    assert.deepEqual([next.players[0].health, next.players[0].sanity], expected);
    assert.equal(next.players[0].grave.at(-1)?.uid, 'cast');
  }
});

test('provisions draws at most two in deck order and cannot cast from an empty deck', () => {
  for (const count of [1, 2, 3]) {
    const game = setup('S04');
    game.players[0].deck = Array.from({ length: count }, (_, i) => ({ uid: `d${i}`, id: 'C02' }));
    const next = cast(game);
    assert.deepEqual(next.players[0].hand.map(c => c.uid), ['d0', 'd1'].slice(0, count));
    assert.deepEqual(next.players[0].deck.map(c => c.uid), count === 3 ? ['d2'] : []);
    assert.deepEqual(next.players[0].grave.map(c => c.uid), ['cast']);
  }
  const game = setup('S04'); game.players[0].grave = [{ uid: 'old', id: 'C02' }];
  assert.ok(!legalActions(game).some(a => a.card === 'cast'));
});

test('grave echoes sample without replacement and never return the casting spell', () => {
  for (const count of [0, 1, 3]) {
    const game = setup('S05');
    game.players[0].grave = Array.from({ length: count }, (_, i) => ({ uid: `g${i}`, id: 'C01' }));
    if (!count) { assert.ok(!legalActions(game).some(a => a.card === 'cast')); continue; }
    const next = cast(game, undefined, () => 0.99);
    assert.deepEqual(next.players[0].hand.map(c => c.uid), count === 1 ? ['g0'] : ['g2', 'g1']);
    assert.deepEqual(next.players[0].grave.map(c => c.uid), count === 1 ? ['cast'] : ['g0', 'cast']);
  }
});

test('steal transfers one random opposing card without exposing it in public projections', () => {
  const game = setup('S06');
  game.players[1].hand = [{ uid: 'private-a', id: 'C01' }, { uid: 'private-b', id: 'M01' }];
  const before = JSON.stringify(mediumObservation(game));
  assert.ok(!before.includes('private-a') && !before.includes('private-b'));
  const next = cast(game, undefined, () => 0.99);
  assert.deepEqual(next.players[0].hand.map(c => c.uid), ['private-b']);
  assert.deepEqual(next.players[1].hand.map(c => c.uid), ['private-a']);
  assert.ok(!JSON.stringify(next.log).includes('private-b'));
  next.active = 1;
  assert.ok(!JSON.stringify(mediumObservation(next)).includes('private-b'));
  const empty = setup('S06'); assert.ok(!legalActions(empty).some(a => a.card === 'cast'));
});

test('selected recovery validates exact own-grave occurrence and kind for both seats', () => {
  for (const owner of [0, 1] as const) for (const [spell, kind] of [['S16', 'C01'], ['S17', 'C04'], ['S18', 'H02']] as const) {
    const game = setup(spell, owner); const enemy = owner === 0 ? 1 : 0;
    const pair: CardInstance[] = [{ uid: 'first', id: kind }, { uid: 'second', id: kind }];
    game.players[owner].grave = [...pair, { uid: 'wrong', id: kind === 'C01' ? 'C04' : 'C01' }];
    game.players[enemy].grave = [{ uid: 'foreign', id: kind }];
    const before = structuredClone(game);
    const source = legalActions(game).find(action => action.card === 'cast' && action.target === 'second')?.source;
    assert.notEqual(source, undefined);
    for (const target of ['wrong', 'foreign', 'missing']) {
      assert.throws(() => applyAction(game, { type: 'play', card: 'cast', source, target }, () => assert.fail('rejected action used RNG')), { message: 'Acción no disponible en este momento.' });
      assert.deepEqual(game, before);
    }
    const next = cast(game, 'second');
    assert.deepEqual(next.players[owner].hand, [pair[1]]);
    assert.deepEqual(next.players[owner].grave.map(c => c.uid), ['first', 'wrong', 'cast']);
    assert.deepEqual(next.players[enemy].grave, before.players[enemy].grave);
  }
});

test('legacy Reminiscencia still recalls only a mind creature', () => {
  const game = setup('M04');
  game.players[0].grave = [{ uid: 'mind', id: 'M01' }, { uid: 'body', id: 'C02' }, { uid: 'spell', id: 'M03' }];
  const targets = legalActions(game).filter(action => action.card === 'cast').map(action => action.target);
  assert.ok(targets.length > 0 && targets.every(target => target === 'mind'));
  assert.deepEqual(cast(game, 'mind').players[0].hand.map(card => card.uid), ['mind']);
});

test('all bots choose legal actions with each new recovery spell and hidden cards', () => {
  for (const id of ['S03', 'S04', 'S05', 'S06', 'S16', 'S17', 'S18'] as const) {
    const game = setup(id);
    game.players[0].grave = [{ uid: 'creature', id: 'C01' }, { uid: 'spell', id: 'C04' }, { uid: 'gear', id: 'H02' }];
    game.players[0].deck = [{ uid: 'unknown-deck', id: 'M01' }];
    game.players[1].hand = [{ uid: 'unknown-hand', id: 'C01' }];
    for (const difficulty of BOT_DIFFICULTIES) {
      const action = chooseBotAction(game, difficulty.id, () => 0.5);
      assert.ok(legalActions(game).some(candidate => JSON.stringify(candidate) === JSON.stringify(action)), `${id} ${difficulty.id}`);
    }
  }
});

test('unknown transfers project only public payment in Hard', () => {
  for (const [id, matter, focus] of [['S04', 2, 0], ['S06', 1, 2]] as const) {
    const game = setup(id);
    game.players[0].deck = [{ uid: 'hidden-deck', id: 'C02' }];
    game.players[1].hand = [{ uid: 'hidden-hand', id: 'M01' }];
    const view = mediumObservation(game);
    const action = view.actions.find(item => item.type === 'play' && item.card === 'cast');
    assert.ok(action);
    const model = hardModel(view);
    const before = structuredClone(model);
    const expected = structuredClone(model);
    const player = expected.players[0];
    player.grave.push(player.hand.splice(0, 1)[0]);
    player.matter -= matter; player.focus -= focus;
    let calls = 0;
    hardExpected(model, action, view, result => {
      calls++;
      assert.deepEqual(result, expected);
      assert.ok(!JSON.stringify(result).includes('hidden-deck'));
      assert.ok(!JSON.stringify(result).includes('hidden-hand'));
      return 0;
    });
    assert.ok(calls > 0);
    assert.deepEqual(model, before);
  }
});
