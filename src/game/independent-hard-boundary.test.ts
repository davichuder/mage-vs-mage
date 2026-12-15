import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import * as e from './engine.ts';
import type { Game } from './engine.ts';
import * as b from './bots.ts';
import * as session from './session.ts';
import { chooseHardAction } from './bots/hard.ts';
import { historicalReplay } from '../../tests/printed-prices.fixture.ts';

const seeded = (seed: number) => () =>
  ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
const sha = (x: unknown) =>
  createHash('sha256').update(JSON.stringify(x)).digest('hex');
const nodes = (x: unknown, out = new Set<object>()): Set<object> => {
  if (x && typeof x === 'object' && !out.has(x)) {
    out.add(x);
    for (const v of Object.values(x)) nodes(v, out);
  }
  return out;
};
const inventory = (g: Game) => [
  ...g.players.flatMap(p => [...p.deck, ...p.hand, ...p.grave, ...p.exile]),
  ...g.units.flatMap(u => [u.card, ...(u.equipment ? [u.equipment] : [])]),
  ...g.reincarnations.map(x => x.card),
  ...(g.pending?.kind === 'reincarnate' ? [g.pending.card] : []),
].map(c => c.uid).sort();

test('S2: detached Hard boundary covers both owners, every phase and pending kind during legal matches', () => {
  const covered = new Set<string>();
  const boundary = (g: Game) => {
    const owner = e.decisionOwner(g);
    const key = `${owner}:${g.phase}:${g.pending?.kind ?? 'none'}:${owner !== g.active}`;
    if (covered.has(key)) return;
    covered.add(key);
    const before = sha(g), view = b.mediumObservation(g);
    const viewBefore = sha(view), originals = nodes(g);
    for (const n of nodes(view)) assert(!originals.has(n));

    const hidden = structuredClone(g);
    hidden.players[1 - owner].hand.reverse();
    for (const card of hidden.players[1 - owner].hand)
      card.id = card.id === 'C01' ? 'H01' : 'C01';
    for (const p of hidden.players) {
      p.deck.reverse();
      for (const card of p.deck)
        card.id = card.id === 'C01' ? 'H01' : 'C01';
      Object.assign(p, {
        unknown: { future: [0.01, 0.99] }, name: 'private-marker',
      });
    }
    hidden.log = [{ text: 'hidden-marker', die: 6 }];
    hidden.rolls = [{ label: 'raw', values: [6, 1] }];
    hidden.lastRoll = { label: 'future', values: [5] };
    Object.assign(hidden, { future: { nested: ['secret'] } });
    for (const n of nodes(hidden))
      if (!Array.isArray(n))
        Object.assign(n, { unknown: { secret: 'nested' } });
    assert.deepEqual(b.mediumObservation(hidden), view);

    const select = (g: Game) => {
      let calls = 0;
      const action = b.chooseBotAction(g, 'hard', () => {
        calls++;
        return 0.37;
      });
      return { action, calls };
    };
    const result = select(g);
    assert.deepEqual(select(hidden), result);
    assert(result.calls >= 1 && result.calls <= 2);
    for (const n of nodes(view)) Object.freeze(n);
    let calls = 0;
    assert.deepEqual(chooseHardAction(view, () => {
      calls++;
      return 0.37;
    }), result.action);
    assert.equal(calls, result.calls);
    assert.equal(sha(view), viewBefore);
    assert.equal(sha(g), before);
  };

  for (const seed of [2, 7, 19, 31]) for (const seat of [0, 1]) {
    const rng = seeded(seed);
    let g = e.createGame('bot', rng), steps = 0;
    const cards = inventory(g);
    assert.equal(cards.length, 60);
    while (g.phase !== 'finished' && steps < 10000) {
      if (!g.pending && g.phase === 'discard' && g.players[g.active].hand.length <= 7) {
        const next = e.applyAction(g, { type: 'end' }, () => assert.fail('cleanup RNG'));
        assert.deepEqual(next, { ...g, phase: 'end-turn' });
        g = next;
        continue;
      }
      steps++;
      boundary(g);
      const before = sha(g), owner = e.decisionOwner(g);
      let calls = 0;
      const action = b.chooseBotAction(
        g, owner === seat ? 'hard' : 'medium',
        () => { calls++; return rng(); },
      )!;
      if (owner === seat) assert(calls >= 1 && calls <= 2);
      assert(e.legalActions(g).some(a =>
        e.actionKey(a) === e.actionKey(action)));
      assert.equal(sha(g), before);
      const next = e.applyAction(g, action, rng);
      assert.equal(sha(g), before);
      assert.deepEqual(inventory(next), cards);
      g = next;
    }
    assert.equal(g.phase, 'finished');
  }

  for (let seed = 1; seed <= 20; seed++) {
    const rng = seeded(seed);
    let g = e.createGame('hotseat', rng), steps = 0;
    while (g.phase !== 'finished' && steps < 10000) {
      if (!g.pending && g.phase === 'discard' && g.players[g.active].hand.length <= 7) {
        const next = e.applyAction(g, { type: 'end' }, () => assert.fail('cleanup RNG'));
        assert.deepEqual(next, { ...g, phase: 'end-turn' });
        g = next;
        continue;
      }
      steps++;
      boundary(g);
      g = e.applyAction(g, b.chooseBotAction(g, 'easy', rng)!, rng);
    }
  }
  for (const owner of [0, 1]) {
    for (const phase of [
      'recharge', 'scrap', 'deploy', 'move', 'combat', 'discard',
    ]) assert([...covered].some(k => k.startsWith(`${owner}:${phase}:`)));
    for (const kind of ['effect', 'opportunity', 'reincarnate'])
      assert([...covered].some(k =>
        k.startsWith(`${owner}:`) && k.includes(`:${kind}:`)));
    assert([...covered].some(k =>
      k.startsWith(`${owner}:`) && k.endsWith(':true')));
  }
});

test('S1/S2: Easy and Medium retain independently captured pre-Hard full-match digests', () => {
  if (!historicalReplay(import.meta.url, 'S1/S2: Easy and Medium retain independently captured pre-Hard full-match digests')) return;
  const expected = {
    easy: '57e21276864c49d5e5bcad7d4107f55ce5ab1aa73854226897e8e0267f43fe65',
    medium: 'f769e2f4467bd5f62ac0fbbe247374447e220d50df0700107b52556cbcc70b08',
  };
  for (const level of ['easy', 'medium'] as const) {
    const hash = createHash('sha256');
    let rngCalls = 0;
    for (const seed of [2, 7, 19, 31]) {
      const source = seeded(seed);
      const rng = () => { rngCalls++; return source(); };
      let game = e.createGame('bot', rng), step = 0;
      while (game.phase !== 'finished' && step < 10000) {
        if (!game.pending && game.phase === 'discard' && game.players[game.active].hand.length <= 7) {
          const next = e.applyAction(game, { type: 'end' }, () => assert.fail('cleanup RNG'));
          assert.deepEqual(next, { ...game, phase: 'end-turn' });
          game = next;
          continue;
        }
        step++;
        const pre = JSON.stringify(game), calls = rngCalls;
        const legacyPre = JSON.stringify(game.phase === 'end-turn' && !game.pending ? { ...game, phase: 'discard' } : game);
        const legal = e.legalActions(game);
        for (const bad of [
          'unknown', 'constructor', '__proto__', '', null, undefined,
        ]) {
          assert.throws(() => b.chooseBotAction(game, bad as never, rng),
            { message: 'Unsupported bot difficulty' });
          assert.equal(JSON.stringify(game), pre);
          assert.equal(rngCalls, calls);
        }
        const privacy = [];
        for (const mode of ['bot', 'hotseat'] as const)
          for (const viewer of [0, 1, undefined] as const) {
            const g = { ...game, mode };
            privacy.push([
              mode, viewer, session.privateHandOwner(g, viewer),
              session.nextViewer(g, viewer),
            ]);
          }
        const automatic = session.automaticAction(game);
        const action = b.chooseBotAction(game, level, rng)!;
        const selectionCalls = rngCalls - calls;
        assert(legal.some(a => e.actionKey(a) === e.actionKey(action)));
        assert.equal(JSON.stringify(game), pre);
        const next = e.applyAction(game, action, rng);
        assert.equal(JSON.stringify(game), pre);
        hash.update(JSON.stringify([
          seed, step, legal, action, selectionCalls, rngCalls,
          legacyPre, JSON.stringify(next), automatic, privacy,
        ]));
        game = next;
      }
      assert.equal(game.phase, 'finished');
    }
    assert.equal(hash.digest('hex'), expected[level]);
  }
});
