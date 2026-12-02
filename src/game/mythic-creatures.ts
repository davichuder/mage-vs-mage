import type { AttackEffect, CardDefinition, CardId, Family } from './catalog.ts';
import { effectNames } from './attack-effects.ts';

const profiles = [
  [1, 2, 1], [2, 1, 1], [1, 1, 2],
  [1, 4, 1], [2, 3, 1], [3, 2, 1], [4, 1, 1], [1, 3, 2], [2, 2, 2], [3, 1, 2], [1, 2, 3], [2, 1, 3],
  [2, 5, 1], [3, 4, 1], [4, 3, 1], [5, 2, 1], [1, 5, 2], [2, 4, 2], [3, 3, 2], [4, 2, 2], [5, 1, 2],
  [1, 4, 3], [2, 3, 3], [3, 2, 3], [4, 1, 3],
] as const;

// IDs and hybrid channels stay fixed independently of printed effects.
const roster: Readonly<Record<Family, readonly (readonly [CardId, string, AttackEffect, 'physical'?])[]>> = {
  body: [
    ['N01', 'Kappa', 'anchor'], ['N02', 'Chupacabras', 'bloodlust'], ['N03', 'Al-mi’raj', 'rend'],
    ['N04', 'Tortuga Dragón', 'purifying-flame'], ['N05', 'Minotauro', 'push'], ['N06', 'Lobisón', 'bloodlust'], ['N07', 'Basilisco', 'anchor'],
    ['N08', 'Kelpie', 'anchor'], ['N09', 'Jabalí de Erimanto', 'push'], ['N10', 'Garm', 'guard'], ['N11', 'Saci', 'overstimulate'], ['N12', 'Nuckelavee', 'bleed'],
    ['N13', 'Behemot', 'spotlight'], ['N14', 'Cíclope', 'rend'], ['N15', 'Hidra de Lerna', 'false-promise'], ['N16', 'Fenrir', 'rend'],
    ['N17', 'Tarasca', 'guard'], ['N18', 'Makara', 'anchor'], ['N19', 'Cerbero', 'knights-promise'], ['N20', 'León de Nemea', 'guard'],
    ['N21', 'Bestia de Gévaudan', 'bleed'], ['N22', 'Dullahan', 'false-promise'], ['N23', 'Oni', 'spotlight'], ['N24', 'Jiangshi', 'false-promise'], ['N25', 'Camazotz', 'bloodlust'],
  ],
  mind: [
    ['N26', 'Kodama', 'knights-promise'], ['N27', 'Puck', 'amnesia'], ['N28', 'Fuego Fatuo', 'spotlight'],
    ['N29', 'Esfinge de Tebas', 'anchor'], ['N30', 'Banshee', 'vertigo'], ['N31', 'Leanan Sídhe', 'false-promise'], ['N32', 'Íncubo', 'delirium'],
    ['N33', 'Alp', 'anchor'], ['N34', 'Mara', 'delirium'], ['N35', 'Rusalka', 'vertigo'], ['N36', 'Eco', 'amnesia'], ['N37', 'Poltergeist', 'scapegoat'],
    ['N38', 'Yuki-onna', 'anchor'], ['N39', 'Lotófago', 'amnesia'], ['N40', 'Medusa', 'anchor'], ['N41', 'Lamia', 'delirium'],
    ['N42', 'Baku', 'guard'], ['N43', 'Morfeo', 'delirium'], ['N44', 'Nøkken', 'spotlight'], ['N45', 'Melínoe', 'delirium'],
    ['N46', 'Kallikántzaro', 'scapegoat'], ['N47', 'Súcubo', 'false-promise'], ['N48', 'Satori', 'guard'], ['N49', 'La Llorona', 'vertigo'], ['N50', 'Náyade del Leteo', 'amnesia'],
  ],
  hybrid: [
    ['N51', 'Domovói', 'knights-promise', 'physical'], ['N52', 'Kitsune', 'scapegoat'], ['N53', 'Jackalope', 'overstimulate', 'physical'],
    ['N54', 'Selkie', 'scapegoat'], ['N55', 'Hipocampo', 'overstimulate', 'physical'], ['N56', 'Ammit', 'rend', 'physical'], ['N57', 'Mujina', 'scapegoat'],
    ['N58', 'Nahual', 'scapegoat', 'physical'], ['N59', 'Quimera', 'rend', 'physical'], ['N60', 'Harpía', 'vertigo'], ['N61', 'Pájaro de Fuego', 'spotlight'], ['N62', 'Draugr', 'false-promise', 'physical'],
    ['N63', 'Toro Celeste', 'push', 'physical'], ['N64', 'Mushussu', 'purifying-flame', 'physical'], ['N65', 'Aqrabuamelu', 'guard', 'physical'], ['N66', 'Tifón', 'delirium'],
    ['N67', 'Kirín', 'knights-promise'], ['N68', 'Mantícora', 'bleed', 'physical'], ['N69', 'Naga', 'knights-promise'], ['N70', 'Fáfnir', 'rend', 'physical'],
    ['N71', 'Akhlut', 'bloodlust', 'physical'], ['N72', 'Roc', 'vertigo'], ['N73', 'Fénix', 'purifying-flame'], ['N74', 'Grifo', 'vertigo'], ['N75', 'Pájaro del Trueno', 'overstimulate'],
  ],
};

export const MYTHIC_CREATURES: CardDefinition[] = (['body', 'mind', 'hybrid'] as const).flatMap(family =>
  roster[family].map(([id, name, attackEffect, hybridChannel], index): CardDefinition => {
    const [atk, res, move] = profiles[index];
    const cost = atk === 5 ? 5 : (atk + res + move) / 2;
    const physical = family === 'body' || hybridChannel === 'physical';
    const matter = family === 'body' ? cost : family === 'mind' ? 0 : physical ? Math.ceil(cost / 2) : Math.floor(cost / 2);
    const reach = physical ? 'Ataque físico a criaturas adyacentes.' : 'Ataque mental a criaturas enemigas de su columna.';
    const text = `${reach} Con 4–5: ${effectNames[attackEffect]}, si corresponde.${family === 'hybrid' ? ' Reencarnación.' : ''}`;
    return { id, name, family, kind: 'creature', matter, focus: cost - matter, copies: 0, atk, res, mov: move === 3 ? 'astral' : move,
      attack: physical ? 'physical' : 'mental', attackEffect, text };
  }),
);
