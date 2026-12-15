import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyAction, createGame, decisionOwner, legalActions } from './engine.ts';
import { botObservation, mediumObservation, chooseBotAction } from './bots.ts';
import { privateInsight } from './session.ts';
import { visibleHand } from './spectator.ts';

function setup(id: 'S28' | 'S29' | 'S30') {
  let n = 0;
  const game = createGame('hotseat', () => n++ % 2 ? 0 : 0.9, undefined, [id]);
  game.active = 0;
  game.phase = 'deploy';
  Object.assign(game.players[0], { hand: [{ uid: 'spell', id }], deck: [0, 1, 2, 3].map(i => ({ uid: `deck${i}`, id: 'C02' as const })), matter: 5, focus: 5 });
  game.players[1].hand = [0, 1, 2, 3, 4].map(i => ({ uid: `rival${i}`, id: 'M01' as const }));
  return game;
}

for (const id of ['S28', 'S29', 'S30'] as const) test(`${id} resolves its private view`, () => {
  const game = setup(id);
  const action = legalActions(game).find(a => a.card === 'spell')!;
  assert.ok(action);
  const next = applyAction(game, action, () => 0);
  const changed = structuredClone(game);
  changed.players[0].deck[0] = { id: 'H01', uid: 'changed-deck' };
  changed.players[1].hand[0] = { id: 'C01', uid: 'changed-hand' };
  const alternate = applyAction(changed, action, () => 0);
  assert.deepEqual(mediumObservation(alternate), mediumObservation(next));
  assert.deepEqual(botObservation(alternate), botObservation(next));
  const insight = privateInsight(next, 0)!;
  assert.ok(insight);
  assert.equal(decisionOwner(next), 0);
  assert.equal(privateInsight(next, 1), undefined);
  assert.equal(privateInsight(next, undefined), undefined);
  assert.equal(visibleHand(next, 0, true), undefined);
  assert.deepEqual(insight.deck.map(c => c.uid), id === 'S28' ? ['deck0', 'deck1', 'deck2'] : id === 'S30' ? ['deck0'] : []);
  assert.deepEqual(insight.hand.map(c => c.uid), id === 'S29' ? ['rival0', 'rival1', 'rival2', 'rival3'] : id === 'S30' ? ['rival0', 'rival1'] : []);
  const publicText = JSON.stringify([next.log, botObservation(next), mediumObservation(next)]);
  assert.doesNotMatch(publicText, /rival[0-9]|deck[0-9]/);
  const before = structuredClone(next);
  assert.throws(() => applyAction(next, { type: 'resolve-insight', choice: '002' }, () => 0), /Acción no disponible/);
  assert.deepEqual(next, before);
  const choice = legalActions(next).find(a => id === 'S28' ? a.choice === '210' : a.type === 'resolve-insight')!;
  const done = applyAction(next, choice, () => 0);
  assert.equal(done.pending, undefined);
  assert.deepEqual(done.players[0].deck.map(c => c.uid), id === 'S28' ? ['deck2', 'deck1', 'deck0', 'deck3'] : ['deck0', 'deck1', 'deck2', 'deck3']);
  assert.deepEqual(done.players[1].hand, game.players[1].hand);
  for (const level of ['easy', 'medium', 'hard', 'very-hard'] as const) {
    const picked = chooseBotAction(next, level, () => 0)!;
    assert.ok(legalActions(next).some(candidate => JSON.stringify(candidate) === JSON.stringify(picked)));
  }
});

test('empty views are illegal and S23 recasts without another payment or hidden bot access', () => {
  for (const id of ['S28', 'S29', 'S30'] as const) {
    const game = setup(id);
    game.players[0].deck = []; game.players[1].hand = [];
    assert.equal(legalActions(game).some(a => a.card === 'spell'), false);
    game.players[0].deck = [{ uid: 'secret-deck', id: 'C02' }];
    game.players[1].hand = [{ uid: 'secret-hand', id: 'M01' }];
    game.players[0].focus = 4;
    game.players[0].hand = [{ uid: 'cast', id: 'S23' }];
    game.players[0].grave = [{ uid: 'recast', id }];
    const action = legalActions(game).find(a => a.recast === 'recast')!;
    assert.ok(action);
    for (const level of ['hard', 'very-hard'] as const) assert.ok(chooseBotAction(game, level, () => 0));
    const next = applyAction(game, action, () => 0);
    assert.equal(next.players[0].matter, 5);
    assert.equal(next.players[0].focus, 2);
    assert.equal(next.pending?.kind, 'insight');
    assert.deepEqual(next.players[0].grave.map(c => c.uid), ['recast', 'cast']);
    const short = setup(id);
    short.players[0].deck = [{ uid: 'one', id: 'C02' }, { uid: 'two', id: 'M01' }];
    short.players[1].hand = [{ uid: 'only', id: 'C02' }];
    const shortNext = applyAction(short, legalActions(short).find(a => a.card === 'spell')!, () => 0);
    const view = privateInsight(shortNext, 0)!;
    assert.equal(view.deck.length, id === 'S28' ? 2 : id === 'S30' ? 1 : 0);
    assert.equal(view.hand.length, id === 'S28' ? 0 : 1);
    if (id === 'S28') assert.deepEqual(legalActions(shortNext).map(a => a.choice), ['01', '10']);
    short.mode = 'bot'; short.active = 1;
    Object.assign(short.players[1], { hand: [{ uid: 'bot-spell', id }], deck: [{ uid: 'bot-deck', id: 'C02' }], matter: 5, focus: 5 });
    const botNext = applyAction(short, legalActions(short).find(a => a.card === 'bot-spell')!, () => 0);
    assert.equal(privateInsight(botNext, 0), undefined);
    assert.equal(privateInsight(botNext, 1), undefined);
  }
});
