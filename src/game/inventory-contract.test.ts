import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { CARDS, makeDeck } from './cards.ts';
import { CARD_BY_ID } from './catalog.ts';
import { pieceGlyph } from './pieces.ts';
import { originalDeck } from '../../tests/original-deck.fixture.ts';

test('expanded display inventory stays separate from the original recipe', () => {
  for (const recipe of [undefined, originalDeck]) {
    assert.deepEqual(makeDeck(0, recipe).map(card => card.id), originalDeck);
  }
  const rows = Object.entries(CARD_BY_ID)
    .filter(([id]) => !Object.hasOwn(CARDS, id))
    .map(([id, card]) => [id, Object.entries(card).sort(), pieceGlyph(card)]);
  assert.equal(rows.length, 187);
  assert.equal(createHash('sha256').update(JSON.stringify(rows)).digest('hex'),
    'c2814931bb3b44a1b2a1fbc36a8a9bd16505b0407840ff484f9414e4ba705c58');
});
