import { PLAYABLE_CARD_BY_ID as CARDS } from './cards.ts';
import type { CardDefinition, CardId, CardInstance } from './cards.ts';

export function publicZone(
  cards: readonly CardInstance[],
  renderFace: (card: CardDefinition) => string,
): string {
  const counts = new Map<CardId, number>();
  for (const card of cards) counts.set(card.id, (counts.get(card.id) ?? 0) + 1);
  if (!counts.size) return '<p>Vacío</p>';
  return `<div class="zone-cards grid grid-cols-1 gap-4 sm:grid-cols-2">${Array.from(counts, ([id, count]) =>
    `<article class="card game-card zone-card"><div class="zone-count flex justify-end sm:justify-end"><span class="badge">×${count}</span></div>${renderFace(CARDS[id])}</article>`,
  ).join('')}</div>`;
}
