import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, legalActions, applyAction, makeUnit, remainingRes } from './engine.ts';
import { mediumObservation } from './bots.ts';
import type { Game } from './engine.ts';

const rng = () => 0.5;
function combat(id: 'N02' | 'N04') {
  let n = 0;
  const game = createGame('hotseat', () => n++ % 2 ? 0 : 0.9, undefined, [id, ...Array(15).fill('C01')]);
  game.active = 0; game.phase = 'combat';
  game.players[0].turns = game.players[1].turns = 2;
  game.units = [makeUnit({ id, uid: 'attacker' }, 0, 6, 0), makeUnit({ id: 'C01', uid: 'target' }, 1, 12, 0)];
  return game;
}
function hit(game: Game, roll = 4) {
  const action = legalActions(game).find(a => a.type === 'attack' && a.target === 'target');
  assert.ok(action);
  return applyAction(game, action, () => (roll - 1) / 6);
}
function advance(game: Game): Game {
  while (game.phase !== 'discard') {
    const action = game.phase === 'recharge' ? { type: 'recharge' as const, choice: 'both' } : { type: 'end' as const };
    game = applyAction(game, action, rng);
  }
  while (game.players[game.active].hand.length > 7) game = applyAction(game, legalActions(game)[0], rng);
  game = applyAction(game, { type: 'end' }, rng);
  assert.equal(game.phase, 'end-turn');
  return applyAction(game, { type: 'end' }, rng);
}

test('sustain effects are offered only on 4–5, including lethal direct hits', () => {
  for (const [id, effect] of [['N02', 'bloodlust'], ['N04', 'purifying-flame']] as const) {
    for (const roll of [3, 4, 5, 6]) {
      const game = combat(id);
      game.units[1].damage = 100;
      const result = hit(game, roll);
      assert.equal(result.units.some(u => u.card.uid === 'target'), false);
      assert.deepEqual(legalActions(result).filter(a => a.type === 'effect').map(a => a.effect), roll === 4 || roll === 5 ? [effect] : []);
    }
  }
});

test('bloodlust primes next own attack, consumes on attack, and expires unused', () => {
  let game = hit(combat('N02'));
  game = applyAction(game, { type: 'effect', effect: 'bloodlust' }, rng);
  const turns = game.players[0].turns;
  assert.equal(game.units[0].printed?.bloodlust, turns + 1);
  game = advance(advance(game));
  assert.equal(game.players[0].turns, turns + 1);
  game.phase = 'combat';
  const target = game.units.find(u => u.card.uid === 'target')!;
  target.damage = 0;
  const before = target.damage;
  game = hit(game, 1);
  assert.equal(game.units.find(u => u.card.uid === 'target')?.damage, before + 3);
  assert.equal(game.units[0].printed?.bloodlust, undefined);
  let unused = applyAction(hit(combat('N02')), { type: 'effect', effect: 'bloodlust' }, rng);
  unused = advance(advance(unused));
  unused = advance(unused);
  assert.equal(unused.units[0].printed?.bloodlust, undefined);
});

test('flame pays immediately, heals before delirium and draw for three own turns, and does not stack', () => {
  let game = combat('N04');
  game.units[0].damage = 1;
  game = hit(game);
  game = applyAction(game, { type: 'effect', effect: 'purifying-flame' }, rng);
  assert.equal(game.units[0].damage, 3);
  assert.equal(game.units[0].printed?.['purifying-flame'], 3);
  for (let i = 0; i < 3; i++) {
    game = advance(game);
    game.players[0].delirium = 1;
    game = advance(game);
    assert.equal(game.units[0].damage, 2 - i);
    const log = game.log.map(entry => entry.text);
    assert.ok(log.findLastIndex(s => s.includes('Llama purificadora')) < log.findLastIndex(s => s.includes('por Delirio')));
    assert.ok(log.findLastIndex(s => s.includes('por Delirio')) < log.findLastIndex(s => s.includes('roba una carta')));
    assert.equal(game.units[0].printed?.['purifying-flame'], i === 2 ? undefined : 2 - i);
  }
  game = advance(advance(game));
  assert.equal(game.units[0].damage, 0);
  let armed = combat('N04');
  armed.units[0].printed = { 'purifying-flame': 2 };
  armed = hit(armed);
  assert.ok(!legalActions(armed).some(a => a.type === 'effect'));
});

test('flame is unavailable below 3 RES and illegal effects leave the state untouched', () => {
  let game = combat('N04');
  game.units[0].damage = remainingRes(game.units[0]) - 2;
  game = hit(game);
  assert.ok(!legalActions(game).some(a => a.type === 'effect'));
  const before = structuredClone(game);
  assert.throws(() => applyAction(game, { type: 'effect', effect: 'purifying-flame' }, rng), /Acción no disponible/);
  assert.deepEqual(game, before);
});

test('bot projection exposes only detached public sustain timers', () => {
  const game = combat('N02');
  game.units[0].printed = { bloodlust: 3, 'purifying-flame': 2 };
  Object.assign(game.units[0].printed, { secret: 42 });
  const observed = mediumObservation(game).units[0];
  assert.deepEqual(observed.printed, { bloodlust: 3, 'purifying-flame': 2 });
  observed.printed!.bloodlust = 7;
  assert.equal(game.units[0].printed!.bloodlust, 3);
  assert.equal(mediumObservation(combat('N02')).units[0].printed, undefined);
});

test('opportunity never triggers or consumes sustain and bloodlust can refresh after its ordinary attack', () => {
  for (const id of ['N02', 'N04'] as const) {
    let game = combat(id);
    if (id === 'N02') game.units[0].printed = { bloodlust: 3 };
    game.active = 1; game.phase = 'move';
    const move = legalActions(game).find(a => a.type === 'move' && a.unit === 'target' && a.cell === 13);
    assert.ok(move);
    game = applyAction(game, move, rng);
    game = applyAction(game, { type: 'opportunity', unit: 'attacker' }, () => 0.5);
    assert.equal(game.units.find(u => u.card.uid === 'target')!.damage, 1);
    assert.equal(game.units[0].printed?.bloodlust, id === 'N02' ? 3 : undefined);
    assert.equal(game.pending, undefined);
  }
  let game = applyAction(hit(combat('N02')), { type: 'effect', effect: 'bloodlust' }, rng);
  game = advance(advance(game));
  game.phase = 'combat';
  game.units.find(u => u.card.uid === 'target')!.damage = 0;
  game = hit(game, 4);
  game = applyAction(game, { type: 'effect', effect: 'bloodlust' }, rng);
  assert.equal(game.units[0].printed?.bloodlust, game.players[0].turns + 1);
});

test('mental Flame spends its third own-turn tick at full RES', () => {
  let n = 0;
  let game = createGame('hotseat', () => n++ % 2 ? 0 : 0.9, undefined, ['N73', ...Array(20).fill('C01')]);
  game.active = 0; game.phase = 'combat';
  game.players[0].turns = game.players[1].turns = 2;
  game.units = [makeUnit({ id: 'N73', uid: 'phoenix' }, 0, 8, 0)];
  const attack = legalActions(game).find(a => a.type === 'attack' && a.target === 'mage-1');
  assert.ok(attack);
  game = applyAction(game, attack, () => 0.6);
  const effect = legalActions(game).find(a => a.type === 'effect' && a.effect === 'purifying-flame');
  assert.ok(effect);
  game = applyAction(game, effect, rng);
  assert.equal(remainingRes(game.units[0]), 1);
  const heals = () => game.log.filter(entry => entry.text.includes('recupera 1 RES por Llama purificadora')).length;
  for (const [index, res] of [2, 3, 3].entries()) {
    const previousRes = remainingRes(game.units[0]);
    const previousTimer = game.units[0].printed?.['purifying-flame'];
    game = advance(game);
    assert.equal(remainingRes(game.units[0]), previousRes);
    assert.equal(game.units[0].printed?.['purifying-flame'], previousTimer);
    assert.equal(heals(), Math.min(index, 2));
    game = advance(game);
    assert.equal(remainingRes(game.units[0]), res);
    assert.equal(mediumObservation(game).units[0].printed?.['purifying-flame'], index === 2 ? undefined : 2 - index);
    assert.equal(heals(), Math.min(index + 1, 2));
  }
});
