import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyAction, createGame } from './engine.ts';
import { PLAYABLE_CARD_BY_ID as cards } from './cards.ts';
import { botObservation, mediumObservation } from './bots.ts';
import { seededRng, simulateMatch } from './simulation.ts';

test('opening selects by creature affordability and consumes RNG only for ties', () => {
  let ties = 0, decisive = 0;
  for (let seed = 0; seed < 128; seed++) {
    let calls = 0;
    const baselineRng = seededRng(seed);
    const baseline = createGame('bot', () => { calls++; return baselineRng(); });
    const responder = 1 - baseline.active as 0 | 1;
    const hand = baseline.players[responder].hand;
    const rank = (matter: number, focus: number) => {
      const payable = [[2, 0], [0, 2], [1, 1]].map(([m, f]) => hand.filter(({ id }) =>
        cards[id].kind === 'creature' && cards[id].matter <= m + matter && cards[id].focus <= f + focus));
      const designs = new Set(payable.flat().map(card => card.id));
      return [designs.size, Math.max(...payable.map(group => group.length)), [...designs].reduce((sum, id) => sum + cards[id].matter + cards[id].focus, 0)];
    };
    const m = rank(1, 0), f = rank(0, 1);
    const difference = m.map((value, i) => value - f[i]).find(value => value !== 0) ?? 0;
    if (difference) decisive++; else ties++;
    for (const tieRoll of difference ? [0.25] : [0.499999, 0.5]) {
      let seen = 0;
      const rng = seededRng(seed);
      const actual = createGame('bot', () => ++seen <= calls ? rng() : tieRoll, undefined, undefined, true);
      const expectedMatter = difference ? difference > 0 : tieRoll < 0.5;
      assert.equal(seen, calls + Number(!difference));
      assert.equal(actual.active, baseline.active);
      assert.deepEqual(actual.rolls, baseline.rolls);
      assert.deepEqual(actual.players[baseline.active], baseline.players[baseline.active]);
      assert.deepEqual(actual.players[responder], { ...baseline.players[responder], matter: Number(expectedMatter), focus: Number(!expectedMatter) });
      assert.equal(actual.players[baseline.active].hand.length, 6);
      assert.equal(actual.players[responder].hand.length, 5);
      assert.match(actual.log[baseline.log.length - 2].text, /recibe \+1 de (Materia|Foco) por jugar en segundo lugar/);
      const visible = JSON.stringify([actual.log, botObservation(actual), mediumObservation(actual)]);
      for (const card of hand) assert.ok(!visible.includes(card.uid));
    }
  }
  assert.ok(ties && decisive);
});

test('a creature-free opening uses exactly one tie draw', () => {
  for (const tie of [0.499999, 0.5]) {
    const draws = [...Array(18).fill(0.999), 0.9, 0.1, tie];
    let i = 0;
    const game = createGame('hotseat', () => draws[i++], undefined, Array(10).fill('M03'), true);
    assert.equal(i, 21);
    assert.deepEqual([game.players[1].matter, game.players[1].focus], tie < 0.5 ? [1, 0] : [0, 1]);
  }
});

test('explicit legacy recipe remains unchanged and normal recharge remains available', () => {
  const recipe = ['C01', 'M01', 'H01', 'C04', 'M03', 'H02'] as const;
  const legacy = createGame('hotseat', seededRng(17), undefined, recipe);
  const explicit = createGame('hotseat', seededRng(17), undefined, recipe, false);
  assert.deepEqual(legacy, explicit);
  const bonus = createGame('hotseat', seededRng(17), undefined, recipe, true);
  assert.deepEqual(bonus.players[bonus.active].hand, legacy.players[legacy.active].hand);
  const recharged = applyAction(bonus, { type: 'recharge', choice: 'both' });
  assert.deepEqual([recharged.players[bonus.active].matter, recharged.players[bonus.active].focus], [1, 1]);
});

test('simulation bonus is opt-in and default matches explicit legacy mode', async () => {
  const job = { index: 0, seed: 23, bots: ['easy', 'easy'] as ['easy', 'easy'] };
  const seen: number[] = [];
  const run = (openingBonus?: boolean) => simulateMatch(job, { openingBonus, chooseAction: game => {
    seen.push(game.players[1 - game.active].matter + game.players[1 - game.active].focus);
    return undefined;
  } });
  const a = await run(), b = await run(false), c = await run(true);
  assert.deepEqual(a, b);
  assert.deepEqual(seen, [0, 0, 1]);
  assert.equal(c.status, 'failed');
});
