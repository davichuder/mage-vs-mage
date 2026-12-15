import test from 'node:test';
import assert from 'node:assert/strict';
import * as cards from './cards.ts';
import * as engine from './engine.ts';
import { CARD_BY_ID } from './catalog.ts';
import { seededRng, planBatch, simulateMatch } from './simulation.ts';
import { originalDeck } from '../../tests/original-deck.fixture.ts';
import { labRevision, supportsLabRevision } from './lab-storage.ts';

const live = () => (cards as typeof cards & { LIVE_CARDS: cards.CardDefinition[] }).LIVE_CARDS;
const createLive = (...args: Parameters<typeof engine.createGame>) => (engine as typeof engine & { createLiveGame: typeof engine.createGame }).createLiveGame(...args);

test('live roster contains all 198 unique playable catalog designs', () => {
  const roster = live();
  assert.equal(Object.keys(CARD_BY_ID).length, 198);
  assert.equal(new Set(roster.map(card => card.id)).size, 198);
  assert.deepEqual(['equipment', 'spell', 'creature'].map(kind => roster.filter(card => card.kind === kind).length), [44, 55, 99]);
  assert.deepEqual(roster.map(card => card.id).sort(), Object.keys(CARD_BY_ID).sort());
  assert.ok(roster.every(card => cards.PLAYABLE_CARD_BY_ID[card.id] === card && cards.makeDeck(0, [card.id])[0].id === card.id));
});

test('all catalog designs are reachable through live games and Lab simulation across fixed seeds', async () => {
  const seen = new Set<string>();
  for (let seed = 0; seed < 256; seed++) {
    const game = createLive('bot', seededRng(seed), ['easy', 'medium']);
    const contents = game.players.map(player => [...player.hand, ...player.deck].map(card => card.id));
    contents[0].forEach(id => seen.add(id));
    let observed: engine.Game | undefined;
    await simulateMatch({ index: 0, seed, bots: ['easy', 'medium'] }, { liveDeck: true, chooseAction: current => { observed = current; return undefined; } });
    assert.ok(observed);
    assert.deepEqual(observed, game);
    const counts = (list: cards.CardId[]) => Object.fromEntries([...new Set(list)].sort().map(id => [id, list.filter(item => item === id).length]));
    assert.deepEqual(counts(contents[0]), counts(contents[1]));
    for (const [kind, quota] of [['equipment', 4], ['spell', 6], ['creature', 14]] as const) {
      const values = Object.entries(counts(contents[0])).filter(([id]) => cards.PLAYABLE_CARD_BY_ID[id as cards.CardId].kind === kind).map(([, count]) => count);
      assert.equal(values.filter(n => n === 2).length, quota / 2);
      assert.equal(values.filter(n => n === 3).length, quota / 2);
      assert.equal(values.length, quota);
    }
  }
  assert.deepEqual([...seen].sort(), Object.keys(CARD_BY_ID).sort());
});

test('sample is reproducible, shared, independently shuffled and uses quotas', () => {
  for (const mode of ['hotseat', 'bot'] as const) {
    const game = createLive(mode, seededRng(71));
    assert.deepEqual(game, createLive(mode, seededRng(71)));
    const all = game.players.map(player => [...player.hand, ...player.deck]);
    assert.deepEqual(all.map(list => list.length), [60, 60]);
    assert.equal(new Set(all.flat().map(card => card.uid)).size, 120);
    const counts = (list: typeof all[number]) => Object.fromEntries([...new Set(list.map(card => card.id))].sort().map(id => [id, list.filter(card => card.id === id).length]));
    assert.deepEqual(counts(all[0]), counts(all[1]));
    assert.notDeepEqual(all[0].map(card => card.id), all[1].map(card => card.id));
    for (const [kind, designs, copies] of [['equipment', 4, 10], ['spell', 6, 15], ['creature', 14, 35]] as const) {
      const entries = Object.entries(counts(all[0])).filter(([id]) => live().some(card => card.id === id && card.kind === kind));
      assert.equal(entries.length, designs);
      assert.equal(entries.reduce((sum, [, count]) => sum + count, 0), copies);
      assert.equal(entries.filter(([, count]) => count === 2).length, designs / 2);
      assert.equal(entries.filter(([, count]) => count === 3).length, designs / 2);
    }
  }
});

test('live sampler consumes the canonical seeded shuffle sequence before dealing', () => {
  const rng = seededRng(821);
  const recipe = (['equipment', 'spell', 'creature'] as const).flatMap((kind, index) => {
    const pool = live().filter(card => card.kind === kind);
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    return pool.slice(0, [4, 6, 14][index]).flatMap((card, i, selected) => Array<cards.CardId>(i < selected.length / 2 ? 2 : 3).fill(card.id));
  });
  assert.deepEqual(createLive('bot', seededRng(821), undefined, undefined, true), engine.createGame('bot', rng, undefined, recipe, true));
});

test('historical recipes and ordered UIDs remain unchanged', () => {
  const counts: Record<string, number> = {};
  assert.deepEqual(cards.makeDeck(0).map(({ id, uid }) => { const n = counts[id] ?? 0; counts[id] = n + 1; assert.equal(uid, `0-${id}-${n}`); return id; }), originalDeck);
  assert.deepEqual(engine.createGame('hotseat', seededRng(9)), engine.createGame('hotseat', seededRng(9), undefined, originalDeck));
  assert.deepEqual(createLive('hotseat', seededRng(9), undefined, originalDeck), engine.createGame('hotseat', seededRng(9), undefined, originalDeck));
});

test('fixed Starter retains its original IDs, copies and seeded shuffle', () => {
  for (const seed of [0, 9, 71]) {
    const rng = seededRng(seed);
    const expected = [0, 1].map(owner => {
      const counts: Record<string, number> = {};
      const deck = originalDeck.map(id => {
        const occurrence = counts[id] ?? 0;
        counts[id] = occurrence + 1;
        return { id, uid: `${owner}-${id}-${occurrence}` };
      });
      for (let i = deck.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [deck[i], deck[j]] = [deck[j], deck[i]];
      }
      return deck;
    });
    const game = engine.createGame('hotseat', seededRng(seed));
    assert.deepEqual(game.players.map(player => [...player.hand, ...player.deck]), expected);
  }
});

test('seeded live initiative differs from the historical recipe in play and simulation', async () => {
  const seed = 0;
  for (const mode of ['hotseat', 'bot'] as const) {
    assert.equal(createLive(mode, seededRng(seed)).active, 0);
    assert.equal(engine.createGame(mode, seededRng(seed), undefined, originalDeck).active, 1);
  }
  const job = planBatch({ gamesPerPair: 30, seed, bots: ['easy', 'medium'] }, true)[0];
  assert.deepEqual(job.bots, ['easy', 'medium']);
  const current = await simulateMatch(job, { maxActions: 1, liveDeck: true });
  const historical = await simulateMatch(job, { maxActions: 1, recipe: originalDeck });
  assert.equal(current.snapshot!.first, 0);
  assert.equal(historical.snapshot!.first, 1);
});

test('Lab jobs assign both starter orientations according to live simulator', async () => {
  const jobs = planBatch({ gamesPerPair: 30, seed: 9, bots: ['easy', 'medium'] }, true);
  for (const job of jobs.slice(0, 8)) {
    const match = await simulateMatch(job, { maxActions: 1, liveDeck: true });
    assert.equal(job.bots[match.snapshot!.first], job.index % 2 === 0 ? 'easy' : 'medium');
  }
});

test('historical H02 uses the selected critical channel; current equipment uses the creature base channel', () => {
  for (const [gear, channel, health, sanity, hand] of [['H02', 'mental', 20, 18, 0], ['E01', 'physical', 16, 20, 1]] as const) {
    let calls = 0;
    let game = engine.createGame('hotseat', () => calls++ % 2 ? 0 : 0.9, undefined, ['C02', gear]);
    game.units = [engine.makeUnit({ id: 'C02', uid: 'attacker' }, 0, 18, 0)];
    game.active = 0; game.phase = 'deploy';
    game.players[0].turns = 2; game.players[0].matter = game.players[0].focus = 10;
    game.players[0].hand = [{ id: gear, uid: 'gear' }];
    game.players[1].hand = [{ id: 'C01', uid: 'victim' }];
    game = engine.applyAction(game, { type: 'play', card: 'gear', target: 'attacker' });
    game.phase = 'combat';
    game = engine.applyAction(game, { type: 'attack', unit: 'attacker', target: 'mage-1', attackType: channel }, () => 0.99);
    assert.equal(game.players[1].health, health);
    assert.equal(game.players[1].sanity, sanity);
    assert.equal(game.players[1].hand.length, hand);
  }
});

test('revisions 6, 7, 8 and 9 are no longer compatible', () => {
  assert.equal(labRevision, 10);
  for (const revision of [6, 7, 8, 9]) assert.equal(supportsLabRevision(revision), false);
});
