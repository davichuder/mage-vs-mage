import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { PLAYABLE_CARD_BY_ID } from './cards.ts';
import { CARD_BY_ID } from './catalog.ts';

test('audited prices cover the complete playable roster and agree with Collection', () => {
  const cards = Object.values(PLAYABLE_CARD_BY_ID).sort((a, b) => a.id.localeCompare(b.id));
  assert.deepEqual(['creature', 'equipment', 'spell'].map(kind => cards.filter(card => card.kind === kind).length), [99, 44, 55]);
  const prices = Object.fromEntries(cards.map(({ id, matter, focus }) => [id, { matter, focus }]));
  assert.equal(createHash('sha256').update(JSON.stringify(prices)).digest('hex'), '39ba2d70bc8c82f2f81f65189658814e2c3609a4a2a223551df130bd944af61d');
  for (const card of cards) {
    assert.deepEqual({ matter: CARD_BY_ID[card.id].matter, focus: CARD_BY_ID[card.id].focus }, prices[card.id], card.id);
  }
  assert.deepEqual(prices.C01, { matter: 5, focus: 0 });
  assert.deepEqual(prices.E31, { matter: 3, focus: 2 });
  assert.deepEqual(prices.M08, { matter: 0, focus: 3 });
});
