import type { CardDefinition, CardId } from './catalog.ts';
import { EQUIPMENT_GLYPHS } from './equipment.ts';
import { MYTHIC_GLYPHS } from './mythic-glyphs.ts';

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
  C05: '<path d="M15 52V25l17-16 17 16v27ZM24 52V34h16v18M24 24h16"/>',
  C06: '<path d="M12 52V20l10-9h20l10 9v32ZM20 20h24M22 31h20M25 52V39h14v13"/>',
  C07: '<path d="m12 52 27-27-5-5 14-9 5 5-9 14-5-5-27 27ZM17 42l5 5"/>',
  C08: '<path d="M24 13h16v12h12v14H40v12H24V39H12V25h12ZM32 17v30M17 32h30"/>',
  M05: '<circle cx="32" cy="30" r="17"/><path d="M22 26h1m18 0h1M22 40l10-5 10 5M19 51h26"/>',
  M06: '<path d="M13 50 21 17 32 8l11 9 8 33ZM20 50h24M24 24h16M32 16v25"/><circle cx="32" cy="31" r="5"/>',
  M07: '<path d="M32 7 20 23l12 12 12-12ZM32 35v20M23 55h18M17 14l-6-5m36 5 6-5"/>',
  M08: '<path d="M15 32c8-13 26-13 34 0-8 13-26 13-34 0ZM32 24a8 8 0 1 0 0 16 8 8 0 0 0 0-16ZM18 50h28"/>',
  H04: '<path d="M32 7 18 23v21l14 12 14-12V23ZM23 27l9-9 9 9M25 39h14"/>',
  H05: '<path d="M14 19 32 9l18 10v22L32 55 14 41ZM22 24l10-6 10 6v13l-10 8-10-8Z"/>',
  H06: '<path d="M32 6 44 19l-5 13 10 19H15l10-19-5-13ZM25 32h14M32 13v27"/>',
  C09: '<path d="M10 52V25h9V14h9v11h8V14h9v11h9v27ZM10 37h44M24 25v12m16 0v15M10 52h44"/>',
  C10: '<path d="M32 8 47 17v22L32 52 17 39V17ZM17 31h30M24 26v10m8-10v13m8-13v10M20 56h24"/>',
  C11: '<path d="M9 32s9-14 23-14 23 14 23 14-9 14-23 14S9 32 9 32Z M32 12v40M15 32h34"/><circle cx="32" cy="32" r="8"/>',
  C12: '<path d="M25 10h14l4 13 10 3 5 17-10 5-6-10v15H22V38l-6 10-10-5 5-17 10-3ZM26 18h12M11 26l8 8m34-8-8 8"/>',
  C13: '<path d="M32 52 12 32C-1 18 17 7 28 18l4 4 4-4C47 7 65 18 52 32ZM16 34h9l5-7 5 13 4-6h9"/>',
  C14: '<path d="M8 35h13l6-15 9 26 6-11h14M13 20l6-5m26 0 6 5M16 48l6 5m20 0 6-5"/>',
  C15: '<path d="M14 14h36v19c0 10-8 18-18 23-10-5-18-13-18-23ZM21 18v26m22-26v26"/><circle cx="32" cy="31" r="6"/>',
  M09: '<path d="M28 8a17 17 0 1 1-8 32c-3 8-11 8-13 4 9-3 5-8 7-17C8 19 16 8 28 8ZM28 22q9-8 18 0M26 54q11-6 22 0"/>',
  M10: '<path d="M32 6 51 21v18L32 55 13 39V21ZM32 16a13 13 0 1 0 10 19 12 12 0 0 1-10-19Z"/>',
  M11: '<path d="M10 25h9l10-9v32l-10-9h-9ZM36 24a12 12 0 0 1 0 16m6-22a20 20 0 0 1 0 28m6-34a28 28 0 0 1 0 40"/>',
  M12: '<path d="M8 19q13-6 24 4 11-10 24-4v25q-13-6-24 4-11-10-24-4ZM32 23v25m-17-22 11 3m-11 5 11 3m12-8 11-3m-11 11 11-3M32 6v8"/>',
  M13: '<path d="m32 10 15 22-15 22-15-22ZM12 15l5 7m30 0 5-7M8 32h6m36 0h6M12 49l5-7m30 0 5 7"/><circle cx="32" cy="32" r="5"/>',
  M14: '<path d="M7 33q25 19 50 0M10 41q9 7 22 7t22-7M14 50q18 11 36 0M32 13l5 10h-10Z"/>',
  M15: '<path d="M9 32Q11 13 32 9q21 4 23 23L32 55ZM15 31q17-12 34 0-17 12-34 0Z"/><circle cx="32" cy="31" r="4"/>',
  H07: '<path d="M29 12a7 7 0 1 0 14 0 7 7 0 1 0-14 0ZM28 22 17 34l9 9-9 12m9-12 13 2 5 10M29 24l11 10h9m0-9v30"/>',
  H08: '<path d="M32 9 47 20v16L32 50 17 36V20ZM9 14v35m46-35v35M9 23h8m30 0h8M26 29h12m-6-6v12"/>',
  H09: '<path d="M12 51q3-22 20-40 17 18 20 40l-11-5-9 7-9-7ZM24 31l4 2m12-2-4 2M10 56h44"/>',
  H10: '<path d="M19 15h26v12l-5 9v13l8 6H16l8-6V36l-5-9ZM12 8l5 4m35-4-5 4"/><circle cx="32" cy="26" r="6"/>',
  H11: '<path d="M50 26A19 19 0 0 0 16 19l-4 7m0-10v10h10m-8 12a19 19 0 0 0 34 7l4-7m0 10V38H42M32 24v16m-8-8h16"/>',
  H12: '<path d="M32 10v43m-11 0h22M11 22h42m-38 0L8 39h14ZM49 22l-7 17h14Z"/><circle cx="32" cy="13" r="4"/>',
  H13: '<path d="M24 9q8 10 16 0l13 9-6 13-5-3v23H22V28l-5 3-6-13ZM22 34l10 5 10-5m-20 9 10 5 10-5"/>',
  H14: '<path d="M46 8 55 9l-1 9-24 24-8-8ZM17 31l16 16M22 40 10 52l4 4 12-12m4-10L48 16M10 14l5 5m-5 0 5-5"/>',
  S03: '<path d="M32 10v43M21 53h22M12 19l40 4M17 20l-8 19h16ZM47 23l-8 19h16Z"/><circle cx="32" cy="10" r="3"/>', // Vital scales
  S04: '<path d="M13 22h38v29H13ZM13 22l7-11h24l7 11M13 31h38M26 31v9h12v-9M32 11v11"/>', // Supply chest
  S05: '<path d="M10 52h30V28a15 15 0 0 0-30 0Zm9-17h12M25 29v12M42 14q10 3 12 14M44 23q6 3 6 9M7 56h49"/>', // Grave echoes
  S06: '<path d="M34 11h18v27M38 16h9v16M12 55v-9l9-10 7-16q7 1 5 8l-2 6 11-5q7-2 9 3L37 45l-6 10ZM9 46l8 9"/>', // Hand snatching a card
  S07: '<path d="M32 8c4 11 15 19 15 30a15 15 0 0 1-30 0c0-7 5-14 8-18l4 9c6-7 5-14 3-21ZM24 50l16-16M23 41h18"/>', // Flame sealing a wound
  S08: '<path d="M32 18v36M25 28h14M12 36v8q0 10 20 10t20-10v-8m-46 6 6-6 6 6m28 0 6-6 6 6"/><circle cx="32" cy="12" r="6"/>', // Anchor
  S09: '<path d="M8 42h48M17 42a15 15 0 0 1 30 0M32 11v7M12 22l5 6m35-6-5 6M8 53h15m18 0h15"/>', // Sunrise
  S10: '<path d="M8 22h24V12l23 20-23 20V42H8m0-10h16M7 16h12m-12 32h12"/>', // Charging arrow
  S11: '<path d="m32 8 21 12v24L32 56 11 44V20ZM38 29q-9-8-15 0t5 13q14 1 14-12-1-9-10-11"/>', // Spiral seal
  S12: '<path d="M12 17q10 3 19-1t21 1l-6 16-5-6-5 13-7-9-7 8-10-22ZM11 48 52 12M47 40q-8 10 0 14 8-4 0-14Z"/>', // Slashed veil
  S13: '<path d="M38 9h17v17L42 39l-8-8 5-5-7-6ZM29 36l-7 7m-8-8 15 15m-9-5L8 57m22-35-8-5m18 25 9 6"/>', // Broken sword
  S14: '<path d="m9 40 22-22 9 9-22 22ZM12 37l10 10M9 52l6-6M35 12h18v18m-17-1 17-17"/>', // Captured blade
  S15: '<path d="M10 17h42l-8-8m8 8-8 8M54 47H12l8-8m-8 8 8 8M20 25v12m-5-6h10M35 35l9-9h5v5l-9 9m-7-7 9 9"/>', // Exchanged arms
  S16: '<path d="M9 53h46M14 48V32a12 12 0 0 1 24 0v16M21 39h10M45 35V10m-8 8 8-8 8 8M21 45h10"/>', // Rising from a grave
  S17: '<path d="M15 50h30a6 6 0 0 0 6-6V17h-9M15 50q-9 0-9-9h30q0 9 9 9M15 41V17a7 7 0 0 1 7-7h27q-7 0-7 7v19M28 18v14m-7-7h14"/>', // Reclaimed scroll
  S18: '<path d="M13 44h38v9H13ZM32 11l13 12-13 14-13-14ZM19 23h26M26 13l-4-5m16 5 4-5M12 29l-5 2m45-2 5 2"/>', // Relic above its plinth
  S19: '<path d="m32 8 21 8v13q0 17-21 26-21-9-21-26V16ZM33 9l-9 17 13 5-9 17 4 7"/>', // Cracked shield
  S20: '<path d="M11 25h6v14h-6Zm6-6h7v26h-7Zm23 0h7v26h-7Zm7 6h6v14h-6ZM24 32h16M32 8v13m-5-5 5 5 5-5M25 52h14"/>', // Dropping strength
  S21: '<path d="M13 46h38l-5-16H18Zm7-16 5-12h14l5 12M32 18V9m-5 0h10M7 54h50M27 39h10"/>', // Dead weight
  S22: '<path d="M11 49h19V27a10 10 0 0 0-19 0Zm23-17h19V16a10 10 0 0 0-19 0ZM17 35h7m-3-4v8m19-18h7m-3-4v8M33 43h19l-5-5m5 5-5 5M8 55h47"/>', // Two sepulchres, one relay
  S23: '<path d="M49 23A19 19 0 1 0 45 48m5-36v12H38M32 19l3 9 9 4-9 4-3 9-3-9-9-4 9-4Z"/>', // Spell replay rune
  S24: '<path d="M8 31h48l-9 12H36v7h8v6H20v-6h8v-7H15ZM32 7v14m-7-7h14M15 13l5 8m29-8-5 8"/>', // Runic anvil
  S25: '<path d="m32 8 24 24-24 24L8 32ZM33 15 24 30l12 4-6 15M11 13l7 7m35-7-7 7M11 51l7-7m35 7-7-7"/>', // Fracture mark
  S26: '<path d="M13 20q19 0 19-10 0 10 19 10v12q0 17-19 23-19-6-19-23ZM26 44a13 13 0 0 0 13-19 13 13 0 0 1-13 19Z"/>', // Moon ward
  S27: '<ellipse cx="32" cy="28" rx="17" ry="21"/><path d="M32 49v8m-8 0h16M25 33l13-16M31 37l8-10"/>', // Mirror
  S28: '<path d="M8 42 24 30l7 9-16 12Zm17-17L41 13l7 9-16 12Zm9 23 16-12 7 9-16 12ZM11 11h11m-5-5v10"/>', // Reading tracks
  S29: '<path d="M8 33q24-27 48 0-24 27-48 0ZM19 16V8h26v8M18 48v8h28v-8"/><circle cx="32" cy="33" r="8"/>', // Eye through a card
  S30: '<path d="M32 9v46M7 26q12-14 24 0-12 14-24 0Zm26 12q12-14 24 0-12 14-24 0Z"/><circle cx="19" cy="26" r="3"/><circle cx="45" cy="38" r="3"/>', // Two fields of view
  S31: '<path d="M12 49V15h23v10m0 18v6H12m10-15h34m-9-9 9 9-9 9M12 49H7"/>', // Forced exit
  S32: '<path d="M46 32a18 18 0 1 1-18-18M53 11H32l8-8m-8 8 8 8M28 25l4 8 8 4-8 4-4 8-4-8-8-4 8-4Z"/>', // Return through an astral portal
  S33: '<path d="M8 24l12 6 12-6-3 11-9 7-9-7Zm24 15 12 6 12-6-3 11-9 7-9-7ZM28 12h20l-6-6m6 6-6 6M35 53H15l6-6m-6 6 6 6"/>', // Swapped allegiance
  S34: '<path d="M32 52 13 34C3 24 14 11 24 17l8 7 8-7c10-6 21 7 11 17ZM8 34h14l5-8 6 16 6-8h17"/>', // Struck pulse
  S35: '<path d="M30 11a10 10 0 0 0-15 4 10 10 0 0 0-4 16 10 10 0 0 0 7 17q3 9 12 4m5-41a10 10 0 0 1 15 4 10 10 0 0 1 4 16 10 10 0 0 1-7 17q-3 9-12 4M33 12l-7 13 11 5-9 12 5 11"/>', // Fractured mind
  S36: '<path d="m32 16 5 10 11-3-5 10 9 7-12 1-3 12-7-9-10 6 2-12-10-5 11-5-1-12 9 7ZM10 10l7 7m35-7-7 7M8 52l8-6m40 6-8-6"/>', // Burst
  S37: '<path d="M17 12h30l8 12v18L43 52H21L9 42V24ZM9 29h46M14 42h36M25 12v17m14 0v13m-16 0v10"/>', // Stone plates
  S38: '<path d="M8 25q24-20 48 0v20q-11-7-24 1-13-8-24-1ZM8 25q10 13 16 9m32-9q-10 13-16 9M32 28v23m-6-6 6 6 6-6"/>', // Suppressing veil
  S39: '<path d="M43 13h9v9L31 43l-10-10ZM16 28l20 20M23 39 10 52l4 4 13-13M39 18l7 7m-12-2 7 7"/>', // Blunted blade
  S40: '<path d="m32 9 20 11v23L32 55 12 43V20Zm-20 11 20 12 20-12M32 32v23M25 14l13 7-10 6 11 6-9 7"/>', // Split matter crystal
  S41: '<path d="M11 26q6-9 14-5 5-13 16-9 9 2 10 11 8 1 7 9M6 35h43M12 44h43M9 53h33"/>', // Rolling fog
  S42: '<path d="M29 13 8 37h22ZM43 21q15 0 15 15T43 51q-11 0-14-10M31 13l-6 39M12 45h9m18-9h10"/>', // Both resources diminished
  S43: '<path d="M10 43h12l8 6h20l6-7-7-2-11 1-9-6H18l-8 4Zm0-2V54M33 31 22 21c-5-7 4-14 11-6 7-8 16-1 11 6Z"/>', // Heart offered in a pact
  S44: '<path d="M9 18q13-4 23 5 10-9 23-5v28q-13-4-23 5-10-9-23-5ZM32 23v28m-16-22 9 3m14 0 9-3M22 10h20m-9-6 9 6-9 6"/>', // Exchanged memory
  S45: '<path d="m40 9 14 2-1 13-20 18-9-9ZM19 28l19 19M26 40 13 53l4 4 13-13M9 15h18l-5-5m5 5-5 5m18 31h16l-5-5m5 5-5 5"/>', // Steel pact
};

export function pieceGlyph(card: CardDefinition): string {
  return `<svg class="piece-icon ${card.family}" data-piece="${card.id}" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">${EQUIPMENT_GLYPHS[card.id] ?? MYTHIC_GLYPHS[card.id] ?? silhouettes[card.id]}</svg>`;
}
