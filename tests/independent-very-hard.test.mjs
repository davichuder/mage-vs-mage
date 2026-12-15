import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import * as engine from '../src/game/engine.ts';
import { chooseBotAction, mediumObservation } from '../src/game/bots.ts';
import * as session from '../src/game/session.ts';
import { chooseVeryHardAction } from '../src/game/bots/very-hard.ts';
import { historicalReplay } from './printed-prices.fixture.ts';

const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const seeded = (seed, count = () => {}) => () => {
  count();
  return (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
};
const references = (value, result = new Set()) => {
  if (value && typeof value === 'object' && !result.has(value)) {
    result.add(value);
    Object.values(value).forEach(child => references(child, result));
  }
  return result;
};
const freeze = value => {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
};
const inventory = game => [
  ...game.players.flatMap(player => [...player.deck, ...player.hand, ...player.grave, ...player.exile]),
  ...game.units.flatMap(unit => [unit.card, ...(unit.equipment ? [unit.equipment] : [])]),
  ...game.reincarnations.map(item => item.card),
  ...(game.pending?.kind === 'reincarnate' ? [game.pending.card] : []),
].map(card => card.uid).sort();

test('S2: existing difficulty traces retain independent pre-Very-Hard digests', () => {
  if (!historicalReplay(import.meta.url, 'S2: existing difficulty traces retain independent pre-Very-Hard digests')) return;
  // Captured from the independently executed baseline, not from Git at test time.
  // Each row is [seed, decisions, RNG calls, winner, complete replay digest].
  const baselines = {
    easy: [
      [2, 208, 301, 0, 'f2111689a6475154408716bd028dcd7b42811d160035d4279d2875019b61109a'],
      [7, 255, 372, 0, '3950eaa16fd61b813e23dbed3c3194289b2d48069f8bbb8e41ac7f0cd0f9eb56'],
      [19, 193, 287, 1, 'f62479663404b5da4e1d2ad7c6afcd5c1e1ab120486d42b126ed56117b44e8fb'],
      [31, 507, 660, 0, '7d8b1c74c8e5f687daf7ae82babc83395e65e3779f87d658a27eb3ac0ec9347c'],
    ],
    medium: [
      [2, 341, 524, 1, 'b582b71ca6257d14699a3295880a07a3b521f262965d498af124c05de64ef4b1'],
      [7, 238, 382, 0, '624b659ea31ec516139be82603dd3b40bab05cbc102966aec0460fc372fa8211'],
      [19, 180, 303, 0, '83c742b70f4e06bc41888b4aa1dcf0fec40be4c93b34cb6aecb1628a3f498455'],
      [31, 204, 337, 0, '96e99f023c3cf9cfeafa9296a370bf1b38b5eecf01ba83cfc611fa3c98fffc4f'],
    ],
    hard: [
      [2, 350, 514, 1, '18cf24ab8a0ec84676903768be8dbbf693d437ed6a2abc18826e40c27fbe7c12'],
      [7, 204, 331, 0, 'd720a77ade6a52c745903ae910525e2b0f336562d7f362ed6d2da68d83ac5b69'],
      [19, 258, 383, 1, '44834f35c714ea3a7a237e66e68e19c57b55c0a523448ee7bc85409f482baedc'],
      [31, 178, 291, 0, '01e8e4fd62b47706d1e0fd17158b229aae853e0ea04e08b8aaf704454fea7a51'],
    ],
  };
  for (const [level, rows] of Object.entries(baselines)) {
    for (const [seed, decisions, expectedCalls, winner, digest] of rows) {
      let calls = 0;
      const rng = seeded(seed, () => calls++);
      let game = engine.createGame('bot', rng), steps = 0;
      const replay = createHash('sha256');
      while (game.phase !== 'finished' && steps < 10000) {
        if (!game.pending && game.phase === 'discard' && game.players[game.active].hand.length <= 7) {
          const next = engine.applyAction(game, { type: 'end' }, () => assert.fail('cleanup RNG'));
          assert.deepEqual(next, { ...game, phase: 'end-turn' });
          game = next;
          continue;
        }
        const before = hash(game), previousCalls = calls;
        const legacyGame = game.phase === 'end-turn' && !game.pending ? { ...game, phase: 'discard' } : game;
        const legal = engine.legalActions(game), automatic = session.automaticAction(game);
        const visibility = [];
        for (const mode of ['bot', 'hotseat']) for (const viewer of [0, 1, undefined]) {
          const viewed = { ...game, mode };
          visibility.push([mode, viewer, session.privateHandOwner(viewed, viewer), session.nextViewer(viewed, viewer)]);
        }
        const action = chooseBotAction(game, level, rng);
        assert.ok(legal.some(candidate => JSON.stringify(candidate) === JSON.stringify(action)));
        assert.equal(hash(game), before);
        const next = engine.applyAction(game, action, rng);
        assert.equal(hash(game), before);
        replay.update(JSON.stringify([legal, action, legacyGame, next, calls - previousCalls, automatic, visibility]));
        game = next;
        steps++;
      }
      assert.equal(game.phase, 'finished');
      assert.deepEqual([steps, calls, game.winner, replay.digest('hex')], [decisions, expectedCalls, winner, digest]);
    }
  }
  const game = engine.createGame('bot', seeded(2)), before = hash(game);
  for (const invalid of ['unknown', 'constructor', '__proto__', '', null, undefined]) {
    let calls = 0;
    assert.throws(() => chooseBotAction(game, invalid, () => { calls++; return 0; }), {
      message: 'Unsupported bot difficulty',
    });
    assert.equal(calls, 0);
    assert.equal(hash(game), before);
  }
});

test('S1/S2: legal complete matches preserve every card and the nested private-information boundary', () => {
  const covered = new Set(), features = new Set();
  let decisions = 0, maxMs = 0, totalMs = 0;
  const results = [];
  const keys = (value, allowed) => assert.ok(Object.keys(value).every(key => allowed.split(',').includes(key)));
  const cardKeys = card => keys(card, 'uid,id');

  function boundary(game) {
    const owner = engine.decisionOwner(game), category = `${owner}:${game.phase}:${game.pending?.kind ?? 'none'}`;
    const present = [game.units.length && 'units', game.units.some(unit => unit.equipment) && 'equipment',
      game.players.some(player => player.grave.length) && 'grave',
      engine.legalActions(game).some(action => action.path?.length) && 'path',
      game.pending && game.pending.owner !== game.active && 'offturn'].filter(Boolean);
    if (covered.has(category) && present.every(feature => features.has(feature))) return;
    covered.add(category);
    present.forEach(feature => features.add(feature));
    const before = hash(game), view = mediumObservation(game), originals = references(game);
    for (const reference of references(view)) assert.ok(!originals.has(reference));
    keys(view, 'phase,reacting,actions,owner,hand,players,units,pending');
    view.hand.forEach(cardKeys);
    view.actions.forEach(action => keys(action, 'type,choice,card,unit,target,cell,source,path,attackType,effect'));
    view.players.forEach(player => {
      keys(player, 'health,sanity,matter,focus,turns,delirium,handCount,deckCount,grave');
      player.grave.forEach(cardKeys);
    });
    view.units.forEach(unit => {
      keys(unit, 'card,owner,cell,bornOn,damage,resPenalty,moved,attacked,stunUntil,bleedOn,equipment');
      cardKeys(unit.card);
      if (unit.equipment) cardKeys(unit.equipment);
    });
    if (view.pending) {
      keys(view.pending, view.pending.kind === 'reincarnate' ? 'kind,card' :
        view.pending.kind === 'opportunity' ? 'kind,target,cell' : 'kind,target');
      if (view.pending.card) cardKeys(view.pending.card);
    }
    const altered = structuredClone(game);
    for (const object of references(altered)) if (!Array.isArray(object)) {
      object.secret = { futureDice: 6, marker: 'PRIVATE' };
    }
    altered.players[1 - owner].hand.forEach((card, index) => { card.id = 'H03'; card.uid = `secret-hand-${index}`; });
    altered.players.forEach(player => {
      player.deck.reverse();
      player.deck.forEach((card, index) => { card.id = 'C04'; card.uid = `secret-deck-${index}`; });
    });
    altered.log = [{ text: 'PRIVATE', die: 6 }];
    altered.rolls = [{ label: 'PRIVATE', values: [6] }];
    altered.lastRoll = altered.rolls[0];
    assert.deepEqual(mediumObservation(altered), view);
    freeze(view);
    for (const sample of [0, 0.47, 0.999999]) {
      let directCalls = 0, adapterCalls = 0;
      const action = chooseVeryHardAction(view, () => { directCalls++; return sample; });
      assert.deepEqual(action, chooseBotAction(altered, 'very-hard', () => { adapterCalls++; return sample; }));
      assert.equal(directCalls, adapterCalls);
      assert.ok(directCalls >= 1 && directCalls <= 2);
      assert.ok(view.actions.some(candidate => JSON.stringify(candidate) === JSON.stringify(action)));
    }
    assert.equal(hash(game), before);
  }

  for (const seed of [2, 7, 19, 31]) for (const seat of [0, 1]) {
    const rng = seeded(seed);
    let game = engine.createGame('bot', rng), steps = 0;
    const cards = inventory(game);
    assert.equal(cards.length, 60);
    while (game.phase !== 'finished' && steps < 10000) {
      if (!game.pending && game.phase === 'discard' && game.players[game.active].hand.length <= 7) {
        const next = engine.applyAction(game, { type: 'end' }, () => assert.fail('cleanup RNG'));
        assert.deepEqual(next, { ...game, phase: 'end-turn' });
        game = next;
        continue;
      }
      boundary(game);
      const before = hash(game), legal = engine.legalActions(game), owner = engine.decisionOwner(game);
      let calls = 0;
      const started = performance.now();
      const action = chooseBotAction(game, owner === seat ? 'very-hard' : 'hard', () => { calls++; return rng(); });
      const elapsed = performance.now() - started;
      if (owner === seat) {
        decisions++;
        maxMs = Math.max(maxMs, elapsed);
        totalMs += elapsed;
        assert.ok(calls >= 1 && calls <= 2);
      }
      assert.equal(hash(game), before);
      assert.ok(legal.some(candidate => JSON.stringify(candidate) === JSON.stringify(action)));
      const next = engine.applyAction(game, action, rng);
      assert.equal(hash(game), before);
      assert.deepEqual(inventory(next), cards);
      game = next;
      steps++;
    }
    assert.equal(game.phase, 'finished');
    results.push({ seed, seat, steps, winner: game.winner, veryHardWon: game.winner === seat });
  }
  const allPending = () => [0, 1].every(owner => ['opportunity', 'effect', 'reincarnate'].every(kind =>
    [...covered].some(category => category.startsWith(`${owner}:`) && category.endsWith(`:${kind}`))));
  for (let seed = 1; seed <= 80 && !allPending(); seed++) {
    const rng = seeded(seed);
    let game = engine.createGame('bot', rng);
    let step = 0;
    while (step < 10000 && game.phase !== 'finished') {
      if (!game.pending && game.phase === 'discard' && game.players[game.active].hand.length <= 7) {
        const next = engine.applyAction(game, { type: 'end' }, () => assert.fail('cleanup RNG'));
        assert.deepEqual(next, { ...game, phase: 'end-turn' });
        game = next;
        continue;
      }
      step++;
      boundary(game);
      game = engine.applyAction(game, chooseBotAction(game, 'easy', rng), rng);
    }
  }
  for (const owner of [0, 1]) {
    for (const phase of ['recharge', 'scrap', 'deploy', 'move', 'combat', 'discard']) {
      assert.ok([...covered].some(category => category.startsWith(`${owner}:${phase}:`)));
    }
    for (const kind of ['opportunity', 'effect', 'reincarnate']) {
      assert.ok([...covered].some(category => category.startsWith(`${owner}:`) && category.endsWith(`:${kind}`)), `${owner}:${kind}`);
    }
  }
  assert.deepEqual([...features].sort(), ['equipment', 'grave', 'offturn', 'path', 'units']);
  console.log(JSON.stringify({ results, categories: covered.size, decisions, maxMs, totalMs }));
});

test('S1/S2: both owners complete tactical sequences with exact resources and error handling', () => {
  const fresh = () => engine.createGame('bot', seeded(11));
  const take = (game, owner, id) => {
    for (const zone of [game.players[owner].hand, game.players[owner].deck]) {
      const index = zone.findIndex(card => card.id === id);
      if (index >= 0) return zone.splice(index, 1)[0];
    }
    throw new Error(`Missing fixture card ${id}`);
  };
  const choose = (game, sample) => {
    const before = JSON.stringify(game);
    let calls = 0;
    const action = chooseBotAction(game, 'very-hard', () => { calls++; return sample; });
    assert.equal(JSON.stringify(game), before);
    assert.ok(calls >= 1 && calls <= 2);
    assert.ok(engine.legalActions(game).some(candidate => JSON.stringify(candidate) === JSON.stringify(action)));
    return action;
  };
  for (const owner of [0, 1]) for (const sample of [0, 0.47, 0.999999]) {
    const enemy = 1 - owner;
    let game = fresh();
    const charge = take(game, owner, 'C03'), mind = take(game, owner, 'M02');
    game.players[owner].deck.push(...game.players[owner].hand);
    game.players[owner].hand = [charge, mind];
    game.active = owner; game.phase = 'deploy'; game.units = [];
    Object.assign(game.players[owner], { turns: 3, matter: 3, focus: 3 });
    Object.assign(game.players[enemy], { health: 2, sanity: 20 });
    let useful = 0;
    for (let step = 0; step < 8 && game.phase !== 'finished'; step++) {
      const action = choose(game, sample);
      if (action.type === 'play') assert.equal(action.card, charge.uid);
      if (action.type !== 'end') useful++;
      game = engine.applyAction(game, action, () => 0);
    }
    assert.equal(game.winner, owner);
    assert.equal(useful, 3);
    assert.equal(game.players[owner].matter, 0);
    assert.equal(game.players[owner].focus, 3);

    game = fresh();
    const guard = take(game, owner, 'C01'), heal = take(game, owner, 'C04');
    const attacker = take(game, enemy, 'M02'), equipment = take(game, enemy, 'H02');
    game.players[owner].deck.push(...game.players[owner].hand);
    game.players[owner].hand = [guard, heal];
    game.active = owner; game.phase = 'deploy';
    game.units = [engine.makeUnit(attacker, enemy, owner === 0 ? 18 : 5, 0)];
    game.units[0].equipment = equipment;
    game.players.forEach(player => player.turns = 3);
    Object.assign(game.players[owner], { health: 1, matter: 5, focus: 0 });
    const action = choose(game, sample);
    assert.equal(action.card, heal.uid);
    const healed = engine.applyAction(game, action, () => 0);
    assert.equal(healed.players[owner].health, 4);
    assert.equal(healed.players[owner].matter, 3);
    const hard = chooseBotAction(game, 'hard', () => sample);
    assert.equal(hard.card, guard.uid);
    let reply = engine.applyAction(game, hard, () => 0);
    reply.active = enemy; reply.phase = 'move'; reply.players[enemy].turns++;
    const move = engine.legalActions(reply).find(candidate => candidate.type === 'move' && candidate.cell === (owner === 0 ? 19 : 4));
    assert.ok(move);
    reply = engine.applyAction(reply, move, () => 0);
    reply = engine.applyAction(reply, { type: 'end' }, () => 0);
    const attack = engine.legalActions(reply).find(candidate => candidate.type === 'attack' &&
      candidate.target === `mage-${owner}` && candidate.attackType === 'physical');
    assert.ok(attack);
    assert.equal(engine.applyAction(reply, attack, () => 0).winner, enemy);
  }
  for (const owner of [0, 1]) {
    const game = fresh(); game.active = owner;
    const before = JSON.stringify(game);
    for (const value of [-1, 1, NaN, Infinity]) {
      assert.throws(() => chooseBotAction(game, 'very-hard', () => value), { message: 'Invalid random source' });
      assert.equal(JSON.stringify(game), before);
    }
    game.phase = 'finished';
    let calls = 0;
    assert.equal(chooseBotAction(game, 'very-hard', () => { calls++; return 0; }), undefined);
    assert.equal(calls, 0);
  }
});
