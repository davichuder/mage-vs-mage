import test from 'node:test';
import assert from 'node:assert/strict';
import { makeDeck, PLAYABLE_CARD_BY_ID } from './cards.ts';
import { CARD_BY_ID } from './catalog.ts';
import type { CardId } from './cards.ts';
import { applyAction, createGame, legalActions, makeUnit } from './engine.ts';

for (const id of ['C08', 'C13', 'M13', 'M08', 'M14', 'H12', 'C14', 'H11'] as CardId[]) {
  test(`${id} playable metadata matches catalog`, () => assert.deepEqual(PLAYABLE_CARD_BY_ID[id], CARD_BY_ID[id]));
}

for (const [id, matter, focus] of [['C14', 1, 0], ['H11', 1, 1]] as const) for (const owner of [0, 1] as const) for (const damage of [0, 1, 3]) {
  test(`${id} heals owner ${owner}, damage ${damage}`, () => {
    let n = 0;
    let game = createGame('hotseat', () => (++n % 2 ? 0.1 : 0.9));
    game.active = owner; game.phase = 'deploy'; game.units = []; game.pending = undefined;
    for (const player of game.players) { player.hand = []; player.deck = []; player.grave = []; player.matter = 10; player.focus = 10; }
    const player = game.players[owner];
    player.hand = makeDeck(owner, [id]);
    const spell = player.hand[0];
    const foe = makeUnit(makeDeck(1 - owner, ['C01'])[0], owner === 0 ? 1 : 0, owner === 0 ? 12 : 6, 0);
    game.units.push(foe);
    const source = owner === 0 ? 0 : 18;
    for (const target of [undefined, foe.card.uid]) {
      const before = JSON.stringify(game);
      assert.throws(() => applyAction(game, { type: 'play', card: spell.uid, source, target }));
      assert.equal(JSON.stringify(game), before);
    }
    assert.equal(legalActions(game).filter(a => a.type === 'play').length, 0);
    const ally = makeUnit(makeDeck(owner, ['C01'])[0], owner, owner === 0 ? 6 : 12, 0);
    ally.damage = damage; ally.resPenalty = 1; ally.bleedOn = 2;
    game.units.push(ally);
    const action = legalActions(game).find(a => a.type === 'play' && a.target === ally.card.uid && a.source === source);
    assert.ok(action);
    const expected = structuredClone(game);
    expected.players[owner].hand = [];
    expected.players[owner].matter -= matter; expected.players[owner].focus -= focus;
    expected.players[owner].grave.push(spell);
    expected.units[1].damage = Math.max(0, damage - 2);
    expected.log.push({ text: `${player.name} juega ${CARD_BY_ID[id].name} desde A${owner === 0 ? 1 : 4}.` });
    game = applyAction(game, action);
    assert.deepEqual(game, expected);
  });
}

const spells: [CardId, 'draw' | 'steal', number, number][] = [
  ['C08', 'draw', 2, 0], ['C13', 'draw', 2, 0], ['M13', 'draw', 0, 2],
  ['M08', 'steal', 0, 3], ['M14', 'steal', 0, 3], ['H12', 'steal', 2, 1],
];
for (const [id, effect, matter, focus] of spells) for (const owner of [0, 1] as const) {
  test(`${id} ${effect}, owner ${owner}`, () => {
    let n = 0;
    let game = createGame('hotseat', () => (++n % 2 ? 0.1 : 0.9));
    game.active = owner; game.phase = 'deploy'; game.units = []; game.pending = undefined;
    for (const player of game.players) { player.hand = []; player.deck = []; player.grave = []; player.matter = 10; player.focus = 10; }
    const player = game.players[owner], opponent = game.players[owner === 0 ? 1 : 0];
    player.hand = makeDeck(owner, [id]);
    const original = JSON.stringify(game);
    assert.throws(() => applyAction(game, { type: 'play', card: player.hand[0].uid, source: 99 }));
    assert.equal(JSON.stringify(game), original);
    assert.equal(legalActions(game).filter(a => a.type === 'play').length, 0);
    if (effect === 'draw') player.deck = makeDeck(owner, ['C01', 'C02']);
    else opponent.hand = makeDeck(owner === 0 ? 1 : 0, ['C01', 'C02']);
    const action = legalActions(game).find(a => a.type === 'play');
    assert.ok(action);
    game = applyAction(game, action, () => 0.75);
    assert.equal(game.players[owner].matter, 10 - matter);
    assert.equal(game.players[owner].focus, 10 - focus);
    assert.deepEqual(game.players[owner].hand.map(c => c.id), effect === 'draw' ? ['C01', 'C02'] : ['C02']);
    assert.deepEqual(game.players[owner === 0 ? 1 : 0].hand.map(c => c.id), effect === 'draw' ? [] : ['C01']);
    assert.deepEqual(game.players[owner].grave.map(c => c.id), [id]);
    assert.deepEqual(game.players[owner === 0 ? 1 : 0].grave, []);
  });
}
