import type { CardId } from '../src/game/cards.ts';

// Initial order matters: the historical shuffle and initiative share one RNG.
export const originalDeck: readonly CardId[] = [
  'C01', 'C01', 'C01', 'C02', 'C02', 'C02', 'C03', 'C03', 'C03', 'C04', 'C04', 'C04',
  'M01', 'M01', 'M01', 'M02', 'M02', 'M02', 'M03', 'M03', 'M03', 'M04', 'M04', 'M04',
  'H01', 'H01', 'H02', 'H02', 'H03', 'H03',
];
