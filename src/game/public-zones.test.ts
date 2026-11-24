import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CARDS } from './cards.ts';
import { publicZone } from './public-zones.ts';
import type { CardInstance, CardDefinition } from './cards.ts';

test('renders only the given zone as counted cards in first-seen order', () => {
  const grave: readonly CardInstance[] = Object.freeze([
    Object.freeze({ uid: 'secret-grave-1', id: 'C02' }),
    Object.freeze({ uid: 'secret-grave-2', id: 'C01' }),
    Object.freeze({ uid: 'secret-grave-3', id: 'C02' }),
  ]);
  const exile: readonly CardInstance[] = Object.freeze([{ uid: 'secret-exile', id: 'C02' }]);
  const before = JSON.stringify({ grave, exile });
  const seen: CardDefinition[] = [];
  const renderFace = (card: CardDefinition) => {
    seen.push(card);
    return `<strong>${card.name}</strong>${card.id === 'C02' ? '<p>Extra detail</p>' : ''}`;
  };
  const graveHtml = publicZone(grave, renderFace);
  const exileHtml = publicZone(exile, renderFace);

  assert.match(graveHtml, /class="zone-cards\b/);
  const articles = [...graveHtml.matchAll(/<article class="card game-card zone-card\b[^>]*>([\s\S]*?)<\/article>/g)].map(match => match[1]);
  assert.equal(articles.length, 2);
  assert.match(articles[0], /^<div class="zone-count [^"]*"><span class="badge">×2<\/span><\/div><strong>Lancero de Vanguardia<\/strong><p>Extra detail<\/p>/);
  assert.match(articles[1], /^<div class="zone-count [^"]*"><span class="badge">×1<\/span><\/div><strong>Guardián de Materia<\/strong>/);
  assert.match(exileHtml, /×1/);
  assert.doesNotMatch(exileHtml, /×2|Guardián de Materia/);
  assert.deepEqual(seen, [CARDS.C02, CARDS.C01, CARDS.C02]);
  assert.doesNotMatch(graveHtml + exileHtml, /secret-|cementerio|exilio|mano|mazo/i);
  assert.equal(JSON.stringify({ grave, exile }), before);
});

test('renders an empty zone without invoking the callback', () => {
  const html = publicZone([], () => { throw new Error('No cards expected'); });
  assert.match(html, /Vacío/);
  assert.doesNotMatch(html, /<article|Cementerio|Exilio/);
});
