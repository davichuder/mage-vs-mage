import { CARDS } from './cards.ts';
import type { Family, AttackType } from './cards.ts';
export type { Family } from './cards.ts';
import { EQUIPMENT } from './equipment.ts';
import { TRIO_SPELLS } from './spell-trios.ts';
import { MYTHIC_CREATURES } from './mythic-creatures.ts';

export type CardId = `${'C' | 'M' | 'H'}${'01' | '02' | '03' | '04' | '05' | '06' | '07' | '08' | '09' | '10' | '11' | '12' | '13' | '14'}` | 'C15' | 'M15' | `${'E' | 'S'}${string}` | `N${number}`;
export type AttackEffect = 'push' | 'bleed' | 'rend' | 'amnesia' | 'vertigo' | 'delirium' | 'anchor' | 'overstimulate' | 'bloodlust' | 'purifying-flame' | 'guard' | 'scapegoat' | 'knights-promise' | 'spotlight' | 'false-promise';
type StatAmounts = readonly (readonly [bar: 'health' | 'sanity' | 'matter' | 'focus', amount: number])[];
export interface CardDefinition {
  id: CardId;
  name: string;
  family: Family;
  kind: 'creature' | 'spell' | 'equipment';
  matter: number;
  focus: number;
  copies: number;
  atk?: number;
  res?: number;
  mov?: 1 | 2 | 'astral';
  attack?: AttackType;
  attackEffect?: AttackEffect;
  healing?: { bar: 'health' | 'sanity' | 'lower'; amount: number };
  spellEffect?: 'draw' | 'draw-grave' | 'heal-unit' | 'steal' | 'damage-unit' | 'mirror' | 'lower-res' | 'raise-res' | 'disarm' | 'usurp' | 'swap-gear' | 'forge' | 'fracture' | 'ward' | 'relay' | 'recast' | 'bounce-enemy' | 'bounce-ally' | 'swap-control' | 'reorder-deck' | 'peek-hand' | 'peek-mixed';
  weaken?: 'base' | 'physical' | 'mental' | 'move';
  opponentLoss?: StatAmounts;
  pact?: { gift: CardDefinition['kind']; rewards: readonly [StatAmounts, StatAmounts] };
  recallKind?: CardDefinition['kind'];
  statusSpell?: { apply: 'push' | 'bleed' | 'vertigo' } | { remove: 'bleed' | 'vertigo' | 'delirium' };
  equipmentEffect?: 'choose' | 'physical' | 'mental' | 'boost' | 'armor';
  text: string;
}

const base: Record<string, CardDefinition> = {
  ...Object.fromEntries(Object.entries(CARDS).map(([id, card]) => [id, { ...card }])),
  C05: { id: 'C05', name: 'Vigía de Piedra', family: 'body', kind: 'creature', matter: 1, focus: 0, copies: 3, atk: 1, res: 3, mov: 1, attack: 'physical', text: 'Movimiento terrestre. Ataca a criaturas adyacentes.' },
  C06: { id: 'C06', name: 'Coloso de Vanguardia', family: 'body', kind: 'creature', matter: 4, focus: 0, copies: 3, atk: 3, res: 5, mov: 1, attack: 'physical', text: 'Movimiento terrestre. Ataca a criaturas adyacentes.' },
  M05: { id: 'M05', name: 'Susurro Astral', family: 'mind', kind: 'creature', matter: 0, focus: 1, copies: 3, atk: 1, res: 1, mov: 'astral', attack: 'mental', text: 'Desplazamiento Astral. Ataca a cualquier criatura enemiga de su columna.' },
  M06: { id: 'M06', name: 'Oráculo del Umbral', family: 'mind', kind: 'creature', matter: 0, focus: 4, copies: 3, atk: 3, res: 3, mov: 'astral', attack: 'mental', text: 'Desplazamiento Astral. Ataca a cualquier criatura enemiga de su columna.' },
  H04: { id: 'H04', name: 'Viajero del Velo', family: 'hybrid', kind: 'creature', matter: 1, focus: 1, copies: 3, atk: 1, res: 2, mov: 'astral', attack: 'mental', text: 'Desplazamiento Astral. Ataca a cualquier criatura enemiga de su columna. Reencarnación.' },
  H05: { id: 'H05', name: 'Guardián del Velo', family: 'hybrid', kind: 'creature', matter: 2, focus: 1, copies: 3, atk: 2, res: 4, mov: 1, attack: 'physical', text: 'Movimiento terrestre. Ataca a criaturas adyacentes. Reencarnación.' },
  C07: { id: 'C07', name: 'Arma de Materia', family: 'body', kind: 'equipment', matter: 3, focus: 0, copies: 3, text: 'El portador elige ataque físico o mental antes de tirar. No cambia alcance ni bloqueos. Máximo uno por criatura.' },
  M07: { id: 'M07', name: 'Arma Onírica', family: 'mind', kind: 'equipment', matter: 0, focus: 3, copies: 3, text: 'El portador elige ataque físico o mental antes de tirar. No cambia alcance ni bloqueos. Máximo uno por criatura.' },
  H06: { id: 'H06', name: 'Arma del Umbral', family: 'hybrid', kind: 'equipment', matter: 2, focus: 1, copies: 3, text: 'El portador elige ataque físico o mental antes de tirar. No cambia alcance ni bloqueos. Máximo uno por criatura. Reencarnación.' },
  C08: { id: 'C08', name: 'Alivio Corporal', family: 'body', kind: 'spell', matter: 1, focus: 0, copies: 3, healing: { bar: 'health', amount: 2 }, text: 'Tu Mago recupera 2 de Vida, hasta un máximo de 20.' },
  M08: { id: 'M08', name: 'Calma Mental', family: 'mind', kind: 'spell', matter: 0, focus: 1, copies: 3, healing: { bar: 'sanity', amount: 2 }, text: 'Tu Mago recupera 2 de Cordura, hasta un máximo de 20.' },
};
for (const id of ['C01', 'C02', 'M01']) base[id].copies = 2;
Object.assign(base.C04, { healing: { bar: 'health', amount: 3 }, text: 'Tu Mago recupera 3 de Vida, hasta un máximo de 20.' });
Object.assign(base.M03, { healing: { bar: 'sanity', amount: 3 }, text: 'Tu Mago recupera 3 de Cordura, hasta un máximo de 20.' });
base.M04.text = 'Devuelve a tu mano una criatura de Mente de tu cementerio.';
base.H02.text = 'El portador elige ataque físico o mental antes de tirar. No cambia alcance ni bloqueos. Reencarnación.';

const additions: [CardId, string, string][] = [
  ['C09', 'C01', 'Muralla de Arcilla'], ['C10', 'C02', 'Centinela de Hierro'], ['C11', 'C05', 'Explorador de Piedra'], ['C12', 'C06', 'Titán de Materia'],
  ['M09', 'M01', 'Espíritu Errante'], ['M10', 'M02', 'Guardián del Sueño'], ['M11', 'M05', 'Voz Astral'], ['M12', 'M06', 'Sabio del Umbral'],
  ['H07', 'H04', 'Nómada del Velo'], ['H08', 'H05', 'Custodio del Velo'], ['H09', 'H04', 'Sombra del Umbral'], ['H10', 'H05', 'Vigía del Umbral'],
  ['C13', 'C04', 'Vigor Corporal'], ['C14', 'C08', 'Pulso Corporal'], ['M13', 'M03', 'Claridad'], ['M14', 'M08', 'Serenidad'],
  ['H11', 'C04', 'Renovación'], ['H12', 'M03', 'Equilibrio'], ['C15', 'C07', 'Escudo de Materia'], ['M15', 'M07', 'Escudo Onírico'], ['H13', 'H02', 'Armadura del Velo'], ['H14', 'H06', 'Hoja del Umbral'],
];
const catalog: Record<string, CardDefinition> = { ...base, ...Object.fromEntries(additions.map(([id, source, name]) => [id, { ...base[source], id, name, copies: 0 }])) };
for (const id of ['H11', 'H12']) Object.assign(catalog[id], { family: 'hybrid', matter: 1, focus: 1 });
for (const [id, effect] of Object.entries({ C08: 'draw', M08: 'steal', C13: 'draw', C14: 'heal-unit', M13: 'draw', M14: 'steal', H11: 'heal-unit', H12: 'steal' }) as [string, NonNullable<CardDefinition['spellEffect']>][]) {
  delete catalog[id].healing;
  catalog[id].spellEffect = effect;
  catalog[id].text = effect === 'draw' ? 'Roba hasta 2 cartas de tu mazo.' : effect === 'steal' ? 'Toma una carta al azar de la mano rival.' : 'Una criatura propia recupera hasta 2 de Resistencia, sin eliminar penalizaciones.';
}
for (const [id, effect] of Object.entries({ H02: 'choose', C07: 'physical', M07: 'mental', H06: 'boost', C15: 'armor', M15: 'armor', H13: 'armor', H14: 'boost' }) as [string, NonNullable<CardDefinition['equipmentEffect']>][]) {
  catalog[id].equipmentEffect = effect;
  if (effect !== 'choose') catalog[id].text = `${effect === 'physical' ? 'El ataque del portador es físico' : effect === 'mental' ? 'El ataque del portador es mental' : effect === 'boost' ? 'El portador obtiene +1 ATQ' : 'El daño de ataques al portador se reduce en 1 si es de 2 o más'}.${catalog[id].family === 'hybrid' ? ' Reencarnación.' : ''}`;
}
export const CARD_BY_ID: Record<string, CardDefinition> = { ...catalog, ...EQUIPMENT, ...TRIO_SPELLS, ...Object.fromEntries(MYTHIC_CREATURES.map(card => [card.id, card])) };
