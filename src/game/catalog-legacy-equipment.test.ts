import test from 'node:test';
import assert from 'node:assert/strict';
import { makeDeck, PLAYABLE_CARD_BY_ID } from './cards.ts';
import type { CardId } from './cards.ts';
import { CARD_BY_ID } from './catalog.ts';
import { applyAction, createGame, legalActions, makeUnit } from './engine.ts';

const ids = ['C07', 'M07', 'H06', 'C15', 'M15', 'H13', 'H14'] as const;
function setup(attacker: CardId = 'C02') {
  let n = 0;
  const game = createGame('hotseat', () => n++ % 2 ? 0 : 0.9);
  game.active = 0; game.phase = 'deploy'; game.pending = undefined;
  for (const player of game.players) Object.assign(player, { matter: 20, focus: 20, turns: 2, hand: [], grave: [], deck: [] });
  game.units = [makeUnit({ uid: 'a', id: attacker }, 0, 6, 0), makeUnit({ uid: 'b', id: 'C01' }, 1, 12, 0)];
  return game;
}
function equip(game: ReturnType<typeof setup>, id: CardId, target: 'a' | 'b') {
  const owner = target === 'a' ? 0 : 1;
  game.active = owner; game.phase = 'deploy';
  const card = makeDeck(owner, [id])[0]; game.players[owner].hand.push(card);
  return applyAction(game, { type: 'play', card: card.uid, target });
}
function hit(game: ReturnType<typeof setup>, type: 'physical' | 'mental', roll = 1) {
  game.active = 0; game.phase = 'combat';
  return applyAction(game, { type: 'attack', unit: 'a', target: 'b', attackType: type }, () => (roll - 0.5) / 6);
}
for (const id of ids) test(`${id} is playable with unchanged catalog metadata`, () => {
  assert.deepEqual(PLAYABLE_CARD_BY_ID[id], CARD_BY_ID[id]);
  assert.equal(makeDeck(0, [id])[0].id, id);
});
for (const creature of ['C02', 'M02'] as const) for (const [gear, types] of [
  [['C07'], ['physical']], [['M07'], ['mental']], [['C07', 'M07'], ['physical', 'mental']],
  [['H02'], ['physical', 'mental']], [['C07', 'H02'], ['physical', 'mental']],
] as const) test(`${creature} ${gear.join('+')} channels and reach`, () => {
  let game = setup(creature);
  for (const id of gear) game = equip(game, id, 'a');
  game.active = 0; game.phase = 'combat';
  assert.deepEqual(legalActions(game).filter(a => a.type === 'attack' && a.target === 'b').map(a => a.attackType), types);
  const bad = types.includes('physical' as never) ? 'mental' : 'physical';
  if (types.length === 1) {
    const before = structuredClone(game);
    assert.throws(() => applyAction(game, { type: 'attack', unit: 'a', target: 'b', attackType: bad }));
    assert.deepEqual(game, before);
  }
  game.units[1].cell = 18;
  assert.equal(legalActions(game).some(a => a.type === 'attack' && a.target === 'b'), creature === 'M02');
  game.units = [game.units[0]]; game.units[0].cell = creature === 'C02' ? 18 : 6;
  if (types.length === 1) {
    const before = structuredClone(game);
    assert.throws(() => applyAction(game, { type: 'attack', unit: 'a', target: 'mage-1', attackType: bad }));
    assert.deepEqual(game, before);
  }
  for (const type of types) {
    const next = applyAction(game, { type: 'attack', unit: 'a', target: 'mage-1', attackType: type }, () => 0);
    assert.deepEqual([next.players[1].health, next.players[1].sanity], type === 'physical' ? [18, 20] : [20, 18]);
  }
});
for (const id of ['H06', 'H14'] as const) for (const type of ['physical', 'mental'] as const) for (const roll of [1, 6]) test(`${id} boosts only selected ${type}, roll ${roll}`, () => {
  let game = equip(setup(), id, 'a');
  if (type === 'mental') game = equip(game, 'M07', 'a');
  game.units[1].resBonus = 5;
  game = hit(game, type, roll);
  assert.equal(game.units[1].damage, 3 + (type === 'physical' && roll === 6 ? 2 : 0));
});
for (const id of ['H06', 'H14'] as const) for (const type of ['physical', 'mental'] as const) test(`${id} direct mage damage stays in ${type}`, () => {
  let game = equip(setup(), id, 'a');
  if (type === 'mental') game = equip(game, 'M07', 'a');
  game.active = 0; game.phase = 'combat'; game.units = [game.units[0]]; game.units[0].cell = 18;
  game = applyAction(game, { type: 'attack', unit: 'a', target: 'mage-1', attackType: type }, () => 0);
  assert.deepEqual([game.players[1].health, game.players[1].sanity], type === 'physical' ? [17, 20] : [20, 17]);
});
for (const id of ['C15', 'M15', 'H13'] as const) for (const creature of ['C01', 'C02'] as const) test(`${id} armor threshold against ${creature}`, () => {
  let game = equip(setup(creature), id, 'b');
  game = hit(game, 'physical');
  assert.equal(game.units[1].damage, 1);
});
test('armor stacks sequentially on total mixed attack and spell damage bypasses armor', () => {
  let game = equip(setup(), 'C15', 'b');
  game = equip(game, 'M15', 'b'); game = equip(game, 'H13', 'b');
  game = equip(game, 'E18', 'a');
  game = hit(game, 'physical');
  assert.equal(game.units[1].damage, 1);
  game.phase = 'deploy'; game.players[0].hand.push({ uid: 'spell', id: 'H03' });
  game = applyAction(game, { type: 'play', card: 'spell', source: 0, target: 'b' });
  assert.equal(game.units[1].damage, 3);
});
for (const [creature, gear, type] of [['C02', 'M07', 'mental'], ['M02', 'C07', 'physical']] as const) test(`${creature} with ${gear} retains original mage blocking and reach`, () => {
  let game = equip(setup(creature), gear, 'a');
  game.units.push(makeUnit({ uid: 'far', id: 'C01' }, 1, 18, 0));
  game.active = 0; game.phase = 'combat';
  const attacks = () => legalActions(game).filter(a => a.type === 'attack' && a.unit === 'a');
  assert.deepEqual(attacks(), (creature === 'C02' ? ['b'] : ['b', 'far']).map(target => ({ type: 'attack', unit: 'a', target, attackType: type })));
  const rejected = { type: 'attack' as const, unit: 'a', target: 'mage-1', attackType: type };
  const before = structuredClone(game);
  assert.throws(() => applyAction(game, rejected));
  assert.deepEqual(game, before);
  game.units = [game.units[0]];
  assert.deepEqual(attacks(), creature === 'M02' ? [rejected] : []);
  if (creature === 'C02') {
    const before = structuredClone(game);
    assert.throws(() => applyAction(game, rejected));
    assert.deepEqual(game, before);
  }
});
for (const armor of ['C15', 'M15', 'H13'] as const) test(`${armor} reduces attacks at two but not one or spell damage`, () => {
  for (const [creature, expected] of [['C01', 1], ['C02', 1]] as const) {
    let game = equip(setup(creature), armor, 'b');
    game = hit(game, 'physical');
    assert.equal(game.units[1].damage, expected);
    assert.equal(game.log.at(-1)?.text, `1 de daño a ${CARD_BY_ID.C01.name}.`);
  }
  let game = equip(setup(), armor, 'b');
  game.active = 0; game.phase = 'deploy';
  game.players[0].hand.push({ uid: 'spell', id: 'S36' });
  const action = legalActions(game).find(a => a.type === 'play' && a.card === 'spell' && a.target === 'b');
  assert.ok(action);
  const start = game.log.length;
  game = applyAction(game, action, () => assert.fail('spell consumed RNG'));
  assert.equal(game.units[1].damage, 2);
  assert.deepEqual(game.log.slice(start).map(entry => entry.text), [`${game.players[0].name} juega Estallido del Umbral desde A1.`]);
  assert.equal(game.players[0].grave.some(card => card.uid === 'spell'), true);
});
test('boost, critical, channel armor, fracture and two total armors compose once per hit', () => {
  let game = equip(setup(), 'H06', 'a');
  game = equip(game, 'E18', 'a');
  for (const id of ['E03', 'M15', 'H13'] as const) game = equip(game, id, 'b');
  game.units[1].resBonus = 20;
  game.active = 0; game.phase = 'deploy';
  game.players[0].hand.push({ uid: 'mark', id: 'S25' });
  const mark = legalActions(game).find(a => a.type === 'play' && a.card === 'mark' && a.target === 'b');
  assert.ok(mark);
  game = applyAction(game, mark);
  assert.equal(game.units[1].fractured, true);
  game = hit(game, 'physical', 6);
  // (2 base + 1 boost + 2 critical - 1 physical armor + 1 mental) * 2 - 2 total armors.
  assert.equal(game.units[1].damage, 8);
  assert.equal(game.units[1].fractured, undefined);
  assert.equal(game.log.at(-1)?.text, `8 de daño a ${CARD_BY_ID.C01.name}.`);
});
for (const id of ['H06', 'H13', 'H14'] as const) test(`${id} reincarnates when bearer dies`, () => {
  let game = equip(setup(), id, 'b');
  game.units[1].damage = 4;
  game = hit(game, 'physical');
  assert.deepEqual(game.pending, { kind: 'reincarnate', owner: 1, card: { uid: `1-${id}-0`, id } });
  const { matter, focus } = game.players[1];
  game = applyAction(game, { type: 'reincarnate', choice: 'yes' }, () => 0);
  assert.deepEqual([game.players[1].matter, game.players[1].focus], [matter - 1, focus - 1]);
  assert.equal(game.players[1].deck.filter(card => card.id === id).length, 1);
  assert.equal(game.players[1].grave.filter(card => card.id === id).length, 0);
});
