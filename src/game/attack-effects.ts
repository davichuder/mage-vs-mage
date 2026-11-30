import type { AttackEffect } from './catalog.ts';

export const effectNames: Record<AttackEffect, string> = {
  push: 'Empuje', bleed: 'Sangrado', rend: 'Hendidura', vertigo: 'Vértigo', amnesia: 'Amnesia', delirium: 'Delirio',
  anchor: 'Anclaje', guard: 'Guardia', overstimulate: 'Sobreestimulación', bloodlust: 'Sed de sangre',
  scapegoat: 'Chivo expiatorio', 'knights-promise': 'Promesa de los Caballeros', spotlight: 'Centro de atención',
  'purifying-flame': 'Llama purificadora', 'false-promise': 'Falsa promesa',
};
