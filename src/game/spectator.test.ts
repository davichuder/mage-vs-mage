import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, legalActions } from './engine.ts';
import { createMatchStats } from './statistics.ts';
import { matchSnapshot } from './statistics.ts';
import { chooseBotAction } from './bots.ts';
import { botForDecision, visibleHand, commitTransition, mayAdvance, botBusyInstruction, fallbackMessages } from './spectator.ts';

test('existing bot instruction remains unchanged while spectator instruction identifies the bot', () => {
  assert.equal(botBusyInstruction(false), 'Elige entre las opciones legales disponibles. Puedes consultar el mazo o el reglamento mientras esperas.');
  assert.equal(botBusyInstruction(true), 'El bot elige entre las opciones legales disponibles. Puedes consultar el mazo o el reglamento mientras esperas.');
});

test('fallback remains a per-decision message for human play and a persistent notice for spectators', () => {
  assert.deepEqual(fallbackMessages(false), { message: 'No se pudo completar esta decisión de Muy difícil; se utilizó Difícil para esta jugada.', fallbackNotice: '' });
  assert.deepEqual(fallbackMessages(true), { message: '', fallbackNotice: 'Al menos una decisión de Muy difícil utilizó Difícil por un error o tiempo de espera.' });
});

test('spectator dispatch follows the decision owner, including reactions, without showing either hand', () => {
  const game = createGame('bot');
  const bots = ['easy', 'hard'] as const;
  assert.equal(botForDecision(game, bots, true), bots[game.active]);
  assert.equal(botForDecision(game, bots, false), game.active === 1 ? 'hard' : undefined);
  game.pending = { kind: 'reincarnate', owner: game.active === 0 ? 1 : 0, card: { uid: 'test', id: 'H01' } };
  assert.equal(botForDecision(game, bots, true), bots[game.pending.owner]);
  assert.equal(visibleHand(game, 0, true), undefined);
  assert.equal(visibleHand(game, 0, false), 0);
});

test('paused spectator permits exactly an explicit step and ordinary play remains unaffected', () => {
  assert.equal(mayAdvance(true, true, false), false);
  assert.equal(mayAdvance(true, true, true), true);
  assert.equal(mayAdvance(true, false, false), true);
  assert.equal(mayAdvance(false, true, false), true);
});

test('committed transition updates shared statistics without mutating the previous game', () => {
  const game = createGame('bot');
  const stats = createMatchStats(game);
  const before = JSON.stringify(game);
  const next = commitTransition(game, legalActions(game)[0], stats);
  assert.notEqual(next, game);
  assert.equal(JSON.stringify(game), before);
  assert.equal(stats.actions, 1);
  assert.equal(stats.first, game.active);
});

test('automatic cleanup does not count as a live match action', () => {
  const game = createGame('bot');
  game.phase = 'discard';
  const stats = createMatchStats(game);
  const before = structuredClone(stats);
  const next = commitTransition(game, { type: 'end' }, stats);
  assert.equal(next.phase, 'end-turn');
  assert.equal(next.active, game.active);
  assert.deepEqual(stats, before);
  commitTransition(next, { type: 'end' }, stats);
  assert.equal(stats.actions, 1);
});

test('spectator helpers drive a complete legal duel and retain concrete match statistics', () => {
  let seed = 23;
  const rng = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  let game = createGame('bot', rng, ['South', 'North']);
  const stats = createMatchStats(game);
  const first = game.active;
  let count = 0;
  while (game.phase !== 'finished' && count < 10000) {
    assert.equal(visibleHand(game, 0, true), undefined);
    const difficulty = botForDecision(game, ['easy', 'easy'], true);
    assert.ok(difficulty);
    const action = chooseBotAction(game, difficulty, rng);
    assert.ok(action);
    const cleanup = !game.pending && game.phase === 'discard' && action.type === 'end';
    game = commitTransition(game, action, stats, rng);
    if (!cleanup) count++;
  }
  assert.equal(game.phase, 'finished');
  const result = matchSnapshot(game, stats);
  assert.equal(result.first, first);
  assert.equal(result.actions, count);
  assert.equal(result.winner, game.winner);
  assert.equal(result.turns, game.turn);
  assert.deepEqual(result.players.map(player => [player.health, player.sanity]), game.players.map(player => [player.health, player.sanity]));
});
