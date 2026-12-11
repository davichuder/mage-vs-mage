import { MYTHIC_CREATURES } from './mythic-creatures.ts';
import { EQUIPMENT } from './equipment.ts';
import { TRIO_SPELLS } from './spell-trios.ts';

export type Family = 'body' | 'mind' | 'hybrid';
export type AttackType = 'physical' | 'mental';
export type LegacyCardId = 'C01' | 'C02' | 'C03' | 'C04' | 'M01' | 'M02' | 'M03' | 'M04' | 'H01' | 'H02' | 'H03';
export type CardId = LegacyCardId | 'C07' | 'M07' | 'H06' | 'C15' | 'M15' | 'H13' | 'H14' | 'C08' | 'C13' | 'C14' | 'H11' | 'M08' | 'M13' | 'M14' | 'H12' | 'C05' | 'C06' | 'C09' | 'C10' | 'C11' | 'C12' | 'M05' | 'M06' | 'M09' | 'M10' | 'M11' | 'M12' | 'H04' | 'H05' | 'H07' | 'H08' | 'H09' | 'H10' | `N${number}` | `E${number}` | `S${number}`;

type PactReward = ReadonlyArray<readonly ['health' | 'sanity' | 'matter' | 'focus', number]>;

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
  attackEffect?: 'anchor' | 'overstimulate' | 'bloodlust' | 'purifying-flame' | 'push' | 'bleed' | 'rend' | 'amnesia' | 'vertigo' | 'delirium' | 'guard' | 'scapegoat' | 'knights-promise' | 'spotlight' | 'false-promise';
  healing?: { bar: 'health' | 'sanity' | 'lower'; amount: number };
  spellEffect?: 'draw' | 'draw-grave' | 'heal-unit' | 'steal' | 'disarm' | 'usurp' | 'swap-gear' | 'forge' | 'fracture' | 'ward' | 'lower-res' | 'raise-res' | 'mirror' | 'damage-unit' | 'relay' | 'recast' | 'bounce-enemy' | 'bounce-ally' | 'swap-control' | 'reorder-deck' | 'peek-hand' | 'peek-mixed';
  opponentLoss?: Array<['health' | 'sanity' | 'matter' | 'focus', number]>;
  pact?: { gift: CardDefinition['kind']; rewards: readonly [PactReward, PactReward] };
  weaken?: 'base' | 'physical' | 'mental' | 'move';
  recallKind?: CardDefinition['kind'];
  statusSpell?: { apply: 'push' | 'bleed' | 'vertigo' } | { remove: 'bleed' | 'vertigo' | 'delirium' };
  equipmentEffect?: 'physical' | 'mental' | 'boost' | 'armor';
  text: string;
}

export const CARDS = {
  C01: { id: 'C01', name: 'Guardián de Materia', family: 'body', kind: 'creature', matter: 2, focus: 0, copies: 3, atk: 1, res: 5, mov: 1, attack: 'physical', text: 'Movimiento terrestre. Una presencia resistente para proteger tu columna.' },
  C02: { id: 'C02', name: 'Lancero de Vanguardia', family: 'body', kind: 'creature', matter: 2, focus: 0, copies: 3, atk: 2, res: 3, mov: 1, attack: 'physical', text: 'Movimiento terrestre. Ataca a criaturas adyacentes.' },
  C03: { id: 'C03', name: 'Corredor de Asalto', family: 'body', kind: 'creature', matter: 3, focus: 0, copies: 3, atk: 2, res: 2, mov: 2, attack: 'physical', text: 'Carga: puede moverse y atacar el turno en que se invoca. Hasta dos pasos ortogonales, con cambio de dirección.' },
  C04: { id: 'C04', name: 'Restauración Corporal', family: 'body', kind: 'spell', matter: 2, focus: 0, copies: 3, text: 'Tu Mago recupera 3 de Vida, hasta un máximo de 20. Necesita una casilla libre de Retaguardia.' },
  M01: { id: 'M01', name: 'Eco Errante', family: 'mind', kind: 'creature', matter: 0, focus: 2, copies: 3, atk: 1, res: 2, mov: 'astral', attack: 'mental', text: 'Desplazamiento Astral. Ataca a cualquier criatura enemiga de su columna.' },
  M02: { id: 'M02', name: 'Centinela Onírico', family: 'mind', kind: 'creature', matter: 0, focus: 3, copies: 3, atk: 2, res: 3, mov: 'astral', attack: 'mental', text: 'Desplazamiento Astral. Ataca a cualquier criatura enemiga de su columna.' },
  M03: { id: 'M03', name: 'Lucidez', family: 'mind', kind: 'spell', matter: 0, focus: 2, copies: 3, text: 'Tu Mago recupera 3 de Cordura, hasta un máximo de 20. Necesita una casilla libre de Retaguardia.' },
  M04: { id: 'M04', name: 'Reminiscencia', family: 'mind', kind: 'spell', matter: 0, focus: 2, copies: 3, text: 'Devuelve a tu mano una criatura de Mente de tu cementerio. Necesita una casilla libre de Retaguardia.' },
  H01: { id: 'H01', name: 'Psíquico', family: 'hybrid', kind: 'creature', matter: 3, focus: 1, copies: 2, atk: 2, res: 3, mov: 'astral', attack: 'mental', text: 'Enlace: puede invocarse en tu Vanguardia o la enemiga. No actúa ese turno. Desplazamiento Astral. Reencarnación.' },
  H02: { id: 'H02', name: 'Equipamiento Fantasmal', family: 'hybrid', kind: 'equipment', matter: 1, focus: 2, copies: 2, text: 'El portador elige ataque físico o mental antes de tirar. No cambia alcance ni bloqueos. Máximo uno por familia por criatura. Reencarnación.' },
  H03: { id: 'H03', name: 'Proyección', family: 'hybrid', kind: 'spell', matter: 2, focus: 2, copies: 2, text: 'Hace 2 de daño a una criatura enemiga de cualquier Vanguardia y 2 a la Cordura de su Mago. Simultáneo, sin dado. El daño vinculado ignora bloqueos.' },
} as Record<CardId, CardDefinition>;

export const CATALOG_CREATURE_BASE: Record<string, CardDefinition> = {
  C05: { id: 'C05', name: 'Vigía de Piedra', family: 'body', kind: 'creature', matter: 1, focus: 0, copies: 3, atk: 1, res: 3, mov: 1, attack: 'physical', text: 'Movimiento terrestre. Ataca a criaturas adyacentes.' },
  C06: { id: 'C06', name: 'Coloso de Vanguardia', family: 'body', kind: 'creature', matter: 4, focus: 0, copies: 3, atk: 3, res: 5, mov: 1, attack: 'physical', text: 'Movimiento terrestre. Ataca a criaturas adyacentes.' },
  M05: { id: 'M05', name: 'Susurro Astral', family: 'mind', kind: 'creature', matter: 0, focus: 1, copies: 3, atk: 1, res: 1, mov: 'astral', attack: 'mental', text: 'Desplazamiento Astral. Ataca a cualquier criatura enemiga de su columna.' },
  M06: { id: 'M06', name: 'Oráculo del Umbral', family: 'mind', kind: 'creature', matter: 0, focus: 4, copies: 3, atk: 3, res: 3, mov: 'astral', attack: 'mental', text: 'Desplazamiento Astral. Ataca a cualquier criatura enemiga de su columna.' },
  H04: { id: 'H04', name: 'Viajero del Velo', family: 'hybrid', kind: 'creature', matter: 1, focus: 1, copies: 3, atk: 1, res: 2, mov: 'astral', attack: 'mental', text: 'Desplazamiento Astral. Ataca a cualquier criatura enemiga de su columna. Reencarnación.' },
  H05: { id: 'H05', name: 'Guardián del Velo', family: 'hybrid', kind: 'creature', matter: 2, focus: 1, copies: 3, atk: 2, res: 4, mov: 1, attack: 'physical', text: 'Movimiento terrestre. Ataca a criaturas adyacentes. Reencarnación.' },
};

export const CATALOG_CREATURE_ADDITIONS: [CardId, CardId, string][] = [
  ['C09', 'C01', 'Muralla de Arcilla'], ['C10', 'C02', 'Centinela de Hierro'], ['C11', 'C05', 'Explorador de Piedra'], ['C12', 'C06', 'Titán de Materia'],
  ['M09', 'M01', 'Espíritu Errante'], ['M10', 'M02', 'Guardián del Sueño'], ['M11', 'M05', 'Voz Astral'], ['M12', 'M06', 'Sabio del Umbral'],
  ['H07', 'H04', 'Nómada del Velo'], ['H08', 'H05', 'Custodio del Velo'], ['H09', 'H04', 'Sombra del Umbral'], ['H10', 'H05', 'Vigía del Umbral'],
];
const creatureSources: Record<string, CardDefinition> = { ...CARDS, ...CATALOG_CREATURE_BASE };

export const PLAYABLE_CARD_BY_ID: Record<CardId, CardDefinition> = {
  ...CARDS,
  ...CATALOG_CREATURE_BASE,
  C07: { id: 'C07', name: 'Arma de Materia', family: 'body', kind: 'equipment', matter: 3, focus: 0, copies: 3, equipmentEffect: 'physical', text: 'El ataque del portador es físico.' },
  M07: { id: 'M07', name: 'Arma Onírica', family: 'mind', kind: 'equipment', matter: 0, focus: 3, copies: 3, equipmentEffect: 'mental', text: 'El ataque del portador es mental.' },
  H06: { id: 'H06', name: 'Arma del Umbral', family: 'hybrid', kind: 'equipment', matter: 2, focus: 1, copies: 3, equipmentEffect: 'boost', text: 'El portador obtiene +1 ATQ. Reencarnación.' },
  C15: { id: 'C15', name: 'Escudo de Materia', family: 'body', kind: 'equipment', matter: 3, focus: 0, copies: 0, equipmentEffect: 'armor', text: 'El daño de ataques al portador se reduce en 1 si es de 2 o más.' },
  M15: { id: 'M15', name: 'Escudo Onírico', family: 'mind', kind: 'equipment', matter: 0, focus: 3, copies: 0, equipmentEffect: 'armor', text: 'El daño de ataques al portador se reduce en 1 si es de 2 o más.' },
  H13: { id: 'H13', name: 'Armadura del Velo', family: 'hybrid', kind: 'equipment', matter: 1, focus: 2, copies: 0, equipmentEffect: 'armor', text: 'El daño de ataques al portador se reduce en 1 si es de 2 o más. Reencarnación.' },
  H14: { id: 'H14', name: 'Hoja del Umbral', family: 'hybrid', kind: 'equipment', matter: 2, focus: 1, copies: 0, equipmentEffect: 'boost', text: 'El portador obtiene +1 ATQ. Reencarnación.' },
  C08: { id: 'C08', name: 'Alivio Corporal', family: 'body', kind: 'spell', matter: 1, focus: 0, copies: 3, spellEffect: 'draw', text: 'Roba hasta 2 cartas de tu mazo.' },
  C13: { id: 'C13', name: 'Vigor Corporal', family: 'body', kind: 'spell', matter: 2, focus: 0, copies: 0, spellEffect: 'draw', text: 'Roba hasta 2 cartas de tu mazo.' },
  C14: { id: 'C14', name: 'Pulso Corporal', family: 'body', kind: 'spell', matter: 1, focus: 0, copies: 0, spellEffect: 'heal-unit', text: 'Una criatura propia recupera hasta 2 de Resistencia, sin eliminar penalizaciones.' },
  H11: { id: 'H11', name: 'Renovación', family: 'hybrid', kind: 'spell', matter: 1, focus: 1, copies: 0, spellEffect: 'heal-unit', text: 'Una criatura propia recupera hasta 2 de Resistencia, sin eliminar penalizaciones.' },
  M13: { id: 'M13', name: 'Claridad', family: 'mind', kind: 'spell', matter: 0, focus: 2, copies: 0, spellEffect: 'draw', text: 'Roba hasta 2 cartas de tu mazo.' },
  M08: { id: 'M08', name: 'Calma Mental', family: 'mind', kind: 'spell', matter: 0, focus: 1, copies: 3, spellEffect: 'steal', text: 'Toma una carta al azar de la mano rival.' },
  M14: { id: 'M14', name: 'Serenidad', family: 'mind', kind: 'spell', matter: 0, focus: 1, copies: 0, spellEffect: 'steal', text: 'Toma una carta al azar de la mano rival.' },
  H12: { id: 'H12', name: 'Equilibrio', family: 'hybrid', kind: 'spell', matter: 1, focus: 1, copies: 0, spellEffect: 'steal', text: 'Toma una carta al azar de la mano rival.' },
  ...Object.fromEntries(CATALOG_CREATURE_ADDITIONS.map(([id, source, name]) => [id, { ...creatureSources[source], id, name, copies: 0 }])),
  ...Object.fromEntries((['E01', 'E02', 'E03', 'E04', 'E05', 'E06', 'E07', 'E08', 'E09', 'E10', 'E11', 'E12', 'E13', 'E14', 'E15', 'E16', 'E17', 'E18', 'E19', 'E20', 'E21', 'E22', 'E23', 'E24', 'E25', 'E26', 'E27', 'E28', 'E29', 'E30', 'E31', 'E32', 'E33', 'E34', 'E35', 'E36'] as const).map(id => [id, EQUIPMENT[id]])),
  ...Object.fromEntries((['S03', 'S04', 'S05', 'S06', 'S07', 'S08', 'S09', 'S10', 'S11', 'S12', 'S13', 'S14', 'S15', 'S16', 'S17', 'S18', 'S19', 'S20', 'S21', 'S22', 'S23', 'S24', 'S25', 'S26', 'S27', 'S28', 'S29', 'S30', 'S31', 'S32', 'S33', 'S34', 'S35', 'S36', 'S37', 'S38', 'S39', 'S40', 'S41', 'S42', 'S43', 'S44', 'S45'] as const).map(id => [id, TRIO_SPELLS[id]])),
  ...Object.fromEntries(MYTHIC_CREATURES.filter(card => card.attackEffect && ['anchor', 'overstimulate', 'bloodlust', 'purifying-flame', 'push', 'bleed', 'rend', 'amnesia', 'vertigo', 'delirium', 'guard', 'scapegoat', 'knights-promise', 'spotlight', 'false-promise'].includes(card.attackEffect)).map(card => [card.id, card as CardDefinition])),
};

// The reference inventory includes historical designs that are never sampled.
export const LIVE_CARDS: CardDefinition[] = [
  ...Object.values(EQUIPMENT), CARDS.C04, CARDS.M03, ...Object.values(TRIO_SPELLS),
  ...MYTHIC_CREATURES,
] as CardDefinition[];

export interface CardInstance { uid: string; id: CardId }

export function makeDeck(owner: number, recipe: readonly CardId[] = Object.values(CARDS).flatMap(card => Array<CardId>(card.copies).fill(card.id))): CardInstance[] {
  const counts: Partial<Record<CardId, number>> = {};
  return recipe.map(id => {
    if (!Object.hasOwn(PLAYABLE_CARD_BY_ID, id)) throw new Error(`Unsupported card: ${id}`);
    const copy = counts[id] ?? 0;
    counts[id] = copy + 1;
    return { uid: `${owner}-${id}-${copy}`, id };
  });
}
