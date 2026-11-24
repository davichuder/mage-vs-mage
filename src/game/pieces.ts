import type { CardDefinition, CardId } from './cards.ts';

// Shared silhouettes keep named cards recognizable at hand and board sizes.
const silhouettes: Record<CardId, string> = {
  C01: '<path d="M18 10h28v9h-4v9l6 20H16l6-20v-9h-4Z"/><path d="M24 10v9m8-9v9m8-9v9M21 28h22M13 54h38"/>',
  C02: '<path d="m32 5 8 13-8 8-8-8Zm0 21v23M22 34h20M20 49h24l5 6H15Z"/>',
  C03: '<path d="m19 40 5-15-5-6L33 8l11 12-2 10-13 9v9h15l5 7H15l5-7Z"/><path d="m34 15 3 5M24 25h11"/>',
  C04: '<path d="M26 8h12v14h14v12H38v14H26V34H12V22h14Z"/><path d="M18 55h28"/>',
  M01: '<path d="M18 47V26a14 14 0 0 1 28 0v21l-7-5-7 5-7-5Z"/><circle cx="27" cy="26" r="2"/><circle cx="38" cy="26" r="2"/><path d="M14 55h36"/>',
  M02: '<path d="m18 17 5 12h18l5-12-9 5-5-13-5 13Z"/><path d="M23 29v16l-7 10h32l-7-10V29M21 39h22"/><circle cx="32" cy="34" r="2"/>',
  M03: '<path d="M23 35a15 15 0 1 1 18 0l-4 8H27Z"/><path d="M26 49h12m-11 6h10M32 3V0M11 12l-5-3m47 3 5-3"/>',
  M04: '<path d="M15 24a18 18 0 1 1 0 19M15 13v13h13"/><path d="M32 20v14l10 5M22 57h23"/>',
  H01: '<circle cx="32" cy="14" r="7"/><path d="m23 25 9-4 9 4-3 18 10 12H16l10-12Z"/><path d="M18 11 9 23l9 12m28-24 9 12-9 12M26 33h12"/>',
  H02: '<path d="m32 7 20 9-4 23-16 16-16-16-4-23Z"/><path d="m32 18 9 7-9 18-9-18Zm0 0v25"/>',
  H03: '<path d="m32 4 7 18 18 10-18 8-7 20-7-20-18-8 18-10Z"/><path d="m32 21 11 11-11 11-11-11Z"/>',
};

export function pieceGlyph(card: CardDefinition): string {
  return `<svg class="piece-icon ${card.family}" data-piece="${card.id}" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">${silhouettes[card.id]}</svg>`;
}
