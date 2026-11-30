import type { CardDefinition, CardId, Family } from './catalog.ts';

// Display order within each equipment family.
const rows: [string, string, number, string][] = [
  ['Botas de Marcha', '+1 movimiento terrestre.', 2, 'M14 12h14v25l9 7v8H12V40h4Z'],
  ['Daga de Acero', '+1 ATQ físico.', 2, 'M32 7 39 32 32 39 25 32ZM23 40h18M32 40v14'],
  ['Escudo de Madera', 'Reduce 1 daño físico de ataques.', 2, 'M13 12h38v20q0 14-19 23Q13 46 13 32ZM22 15v27m10-27v36m10-36v27'],
  ['Espíritu de Rakshasa', 'Al destruir una criatura enemiga, tu Mago recupera 1 Vida.', 3, 'M14 46q2-31 18-34 16 3 18 34l-9-5-9 9-9-9ZM23 28l5 3m13-3-5 3'],
  ['Guantelete de Réplica', 'Si el objetivo sigue vivo y al alcance, puedes darle un segundo golpe sin tirar otra vez. Solo el primer golpe puede aplicar estado o crítico. Desde el tercero, cada dado debe superar la primera tirada y cada golpe suma una penalización de −1 ATQ. La cadena termina si falla el dado, muere el objetivo o el ATQ llegaría a 0.', 5, 'M17 51V30l5-3V15h6v12-16h6v16-13h6v13-9h6v21l-8 12Z'],
  ['Lanza Imparable', 'Los ataques del portador ignoran las reducciones de daño del objetivo. El objetivo aún puede esquivarlos.', 4, 'M10 51 40 21 39 16 54 10 48 25 43 24 13 54ZM17 44l3 3M44 20l10-10'],
  ['Manta de Nemea', 'Previene el primer estado que recibiría el portador desde que se equipó. No evita el daño del golpe.', 4, 'M21 10q11 9 22 0l10 13-6 29H17l-6-29ZM21 10l11 25 11-25'],
  ['Núcleo de Gólem', 'Inmune a Empuje.', 3, 'M32 8 51 20v24L32 56 13 44V20ZM22 25h20v17H22ZM27 31h10'],
  ['Núcleo Vital', '+2 resistencia actual y máxima.', 3, 'M32 53 14 35Q3 20 17 15q9-3 15 7 6-10 15-7 14 5 3 20ZM25 32h14m-7-7v14'],
  ['Peto de Espinas', 'Si el portador recibe daño de un ataque y sobrevive, devuelve 1 de daño a la criatura atacante. Ese daño no se vuelve a reflejar.', 4, 'M22 9q10 8 20 0l11 10-7 12-4-3v23H22V28l-4 3-7-12ZM22 38l-7 5m27-5 7 5M32 34v12'],
  ['Sangre de Fénix', 'Al morir, tu Mago recupera 1 Vida.', 3, 'M32 8q-14 18-8 26-11-4-9 8 3 13 17 13t17-13q2-12-9-8 6-8-8-26ZM32 33q-9 12 0 16 9-4 0-16'],
  ['Sangre de Troll', 'Cura 1 resistencia al inicio de tu turno.', 4, 'M32 7q-18 22-18 32a18 18 0 0 0 36 0Q50 29 32 7ZM25 39h14m-7-7v14'],
  ['Aguja Certera', 'Los ataques del portador no se pueden esquivar. Las reducciones de daño del objetivo siguen funcionando.', 3, 'M10 54 52 12M46 12h6v6M17 42l5 5M10 54l9-2-7-7Z'],
  ['Almas de Venganza', 'Si un ataque destruye al portador, la criatura atacante recibe el mismo daño que infligió en ese golpe. Ese daño no se vuelve a reflejar.', 4, 'M14 45V29a10 10 0 0 1 20 0v16l-5-4-5 4-5-4ZM35 37V22a8 8 0 0 1 16 0v15l-4-3-4 3-4-3Z'],
  ['Teletransportador', 'Si el portador puede moverse por tierra, tira un dado automáticamente al empezar Maniobra. Con 4–6 se mueve como una criatura astral, sin golpes de oportunidad. Con 1–3 se mueve normalmente.', 4, 'M15 52h34M19 52V28a13 13 0 1 1 26 0v24M25 47V28a7 7 0 1 1 14 0v19ZM29 36h7m-3-3 3 3-3 3M10 28h5m34 0h5'],
  ['Casco Fantasmal', 'Reduce 1 daño mental de ataques.', 2, 'M12 38V29a20 20 0 0 1 40 0v9l-8-4-5 6-7-6-7 6-5-6ZM21 27h6m10 0h6'],
  ['Corona de Lich', 'La primera vez que el portador fuera a ser destruido, la Corona va al cementerio en su lugar y el portador queda con 1 de Resistencia.', 5, 'M12 20 20 47h24l8-27-12 8-8-18-8 18ZM20 52h24M27 39h10'],
  ['Daga Fantasmal', '+1 ATQ mental.', 2, 'M32 7q14 14 5 29l-5 5-5-5Q18 21 32 7ZM22 41h20M32 41v13M14 17l4 4m32-4-4 4'],
  ['Espíritu de Wendigo', 'Al destruir una criatura enemiga, tu Mago recupera 1 Cordura.', 3, 'M21 25 13 13l2 15M43 25l8-12-2 15M20 29q12-15 24 0l-3 16-9 8-9-8ZM26 34h3m6 0h3'],
  ['Mente Divina', 'Para seguir atacando, tira un dado. Si iguala o supera el primer dado de la cadena, úsalo para golpear al mismo objetivo o a uno nuevo al alcance. No puedes volver a un objetivo que dejaste. Cada golpe repetido suma −1 ATQ, sin crítico ni estado; el primero contra cada objetivo se resuelve normalmente. La cadena acaba si fallas, decides parar o no queda un objetivo nuevo ni una repetición que haga daño.', 5, 'M18 38q-7-6-3-14 2-7 10-7 7-10 14-3 12-1 12 11 5 9-4 15v8H18ZM32 16v31M22 28h6m8 6h7'],
  ['Piel de Ouroboros', 'Cuando el portador es destruido, elige una sola carta para devolver a tu mano: la criatura o un equipo que llevaba, incluida esta Piel. La carta recuperada no puede reencarnar; la otra sigue las reglas normales.', 5, 'M46 19a19 19 0 1 0 5 22M46 19l-1-11 10 7-4 11ZM20 29l4 4m-4 6 4 4'],
  ['Sangre de Qilin', 'Al morir, tu Mago recupera 1 Cordura.', 3, 'M15 46 19 27l9-7 4-12 5 12 9 7 3 19-8 7H23ZM24 32l4 3m12-3-4 3M27 44h10'],
  ['Velo Esquivo', 'Esquiva sin tirar el primer ataque que recibe el portador desde que se equipó. Si el ataque ignora la evasión, no gasta el uso del Velo.', 4, 'M12 17Q28 22 47 9Q41 22 46 33Q50 42 54 45Q37 46 23 55Q27 44 22 34Q17 24 12 17ZM19 24q9 3 19-4M26 34q7 0 14-5M30 45l11-6'],
  ['Visor de Calma', 'El portador no puede recibir Vértigo. No evita el daño ni protege de otros estados.', 3, 'M8 26l8-5h32l8 5-5 16H38l-6-5-6 5H13ZM15 28h12l-3 8h-7ZM37 28h12l-2 8h-7Z'],
  ['Anillo de Draugr', 'Inmune a Hemorragia.', 3, 'M32 20a16 16 0 1 0 0 32 16 16 0 0 0 0-32ZM25 20l7-11 7 11-7 8Z'],
  ['Armadura Mítica', 'De cada ataque recibido, resta 1 al daño físico y 1 al daño mental por separado, sin bajar de 0 en ninguno de los dos.', 5, 'M23 9q9 10 18 0l12 9-7 13-4-3v23H22V28l-4 3-7-13ZM22 34l10 5 10-5M32 39v11'],
  ['Botas de Hermes', '+2 movimiento terrestre.', 4, 'M16 12h15v25l12 7v8H13V40h3ZM36 17l10-7-2 8 8-2-8 9h-8'],
  ['Colmillos Vampíricos', 'Cura 1 resistencia al causar daño de ataque.', 4, 'M12 24q20-12 40 0v13q-20 12-40 0ZM19 28l4 14 5-13m8 0 5 13 4-14'],
  ['Corazón de Tarasca', 'Al final de tu turno, el portador gana +1 de Resistencia actual y máxima si no se movió y otro +1 si no atacó. Si no hizo ninguna de las dos acciones, gana +2. El aumento acumulado no puede superar +6.', 5, 'M32 52 14 35Q5 20 18 15q8-2 14 7 6-9 14-7 13 5 4 20ZM25 32h14M32 25v14M14 12l5 5m31-5-5 5'],
  ['Cuerno de Hiisi', 'Hasta 4 intentos por turno, propio o rival. Ante un golpe que pueda esquivar, incluso de oportunidad, gasta un intento y tira un dado. Solo esquiva si supera el dado del atacante. Si empata o saca menos, igual gasta el intento.', 5, 'M15 13q2 27 21 31 10 2 14-9-1 17-16 19Q14 53 15 13ZM20 25l8-3m-4 12 8-3m-3 11 8-3'],
  ['Daga Mítica', 'Añade +1 de ATQ físico y +1 mental si el portador se movió este turno, o +2 de cada tipo si no se movió. El alcance y el tipo de crítico no cambian.', 5, 'M32 6 42 27 32 40 22 27ZM20 40h24M32 40v15M13 18l5 2m33-2-5 2'],
  ['Espíritu de Pishacha', 'Cuando el portador destruye una criatura enemiga, tu Mago recupera 2 en la menor de sus dos barras: Vida o Cordura. Si están empatadas, recupera 1 en cada una.', 5, 'M15 47q1-28 17-36 16 8 17 36l-9-5-8 9-8-9ZM22 29l6 3m14-3-6 3M26 40h12'],
  ['Flecha Perforante', 'Si hay una criatura enemiga en la casilla inmediatamente detrás del objetivo, en la misma línea del ataque, también recibe el golpe. Usa la misma tirada del atacante; la segunda criatura aplica sus propias defensas y no recibe estados por ese golpe.', 4, 'M11 52 49 14M42 13l10-2-2 10M12 42l10 10M10 48l6 6'],
  ['Granada Kamikaze', 'Cuando el portador es destruido, causa 1 de daño a cada criatura en una casilla contigua por un lado, aliada o enemiga. No afecta a las diagonales ni a los Magos.', 4, 'M24 19h16l4 7v19l-6 8H26l-6-8V26ZM27 13h10v6M23 31h18M32 25v23M43 10l5-5'],
  ['Planificador', 'El portador puede atacar una vez a cada objetivo que tenga al alcance en este combate. Cada objetivo nuevo requiere una tirada normal, con posibilidad de estado o crítico. Puedes terminar la cadena en cualquier momento.', 5, 'M13 13h38v38H13ZM19 22h9m7 0h9M19 32h9m7 0h9M19 42h9m7 0h9'],
  ['Sangre de Ymir', 'Cuando el portador es destruido, tu Mago recupera 2 en la menor de sus dos barras: Vida o Cordura. Si están empatadas, recupera 1 en cada una.', 4, 'M32 8q-17 21-17 31a17 17 0 0 0 34 0Q49 29 32 8ZM23 37h18m-9-9v18M12 18l5 4m35-4-5 4'],
];

export const NEW_EQUIPMENT_IDS = rows.map((_, i) => `E${String(i + 1).padStart(2, '0')}` as CardId);
export const NEW_EQUIPMENT_SET = new Set(NEW_EQUIPMENT_IDS);
export const EQUIPMENT = Object.fromEntries(rows.map(([name, text, cost], i) => {
  const id = NEW_EQUIPMENT_IDS[i];
  const family: Family = i < 12 ? 'body' : i < 24 ? 'mind' : 'hybrid';
  return [id, { id, name, text, family, kind: 'equipment', copies: 0,
    matter: family === 'body' ? cost : family === 'hybrid' ? Math.ceil(cost / 2) : 0,
    focus: family === 'mind' ? cost : family === 'hybrid' ? Math.floor(cost / 2) : 0 } satisfies CardDefinition];
})) as Record<CardId, CardDefinition>;
export const EQUIPMENT_GLYPHS = Object.fromEntries(rows.map((row, i) => [NEW_EQUIPMENT_IDS[i], `<path d="${row[3]}"/>`])) as Record<CardId, string>;
