import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyAction, createGame, legalActions, makeUnit } from './engine.ts';
import { BOT_DIFFICULTIES, chooseBotAction, mediumObservation } from './bots.ts';
import type { CardId } from './cards.ts';

test('status orders for the wrong owner leave the ward, state and RNG unchanged', () => {
  const game = setup();
  game.units[1].bleedOn = 2;
  const before = structuredClone(game);
  for (const [card, target] of [['0-S07-0', 'enemy'], ['0-S11-0', 'ally']]) {
    const action = { type: 'play' as const, card, source: 0, target };
    assert.throws(() => applyAction(game, action, () => assert.fail('Rejected action rolled')), {
      message: 'Acción no disponible en este momento.',
    });
    assert.deepEqual(game, before);
  }
  assert.equal(Object.hasOwn(mediumObservation(game).units[1], 'statusShieldUsed'), false);
});

test('status spells and Nemean Cloak are available in explicit recipes', () => {
  let n = 0;
  const game = createGame('hotseat', () => n++ % 2 ? 0 : 0.9, undefined,
    ['C01', 'E07', 'S07', 'S08', 'S09', 'S10', 'S11', 'S12'] as CardId[]);
  game.active = 0;
  game.phase = 'deploy';
  game.players[0].matter = 20;
  game.players[0].focus = 20;
  game.units = [makeUnit({ uid: 'ally', id: 'C01' }, 0, 6, 0)];
  game.units[0].bleedOn = 2;
  const spell = [...game.players[0].hand, ...game.players[0].deck].find(card => card.id === ('S07' as CardId))!;
  game.players[0].hand = [spell];
  assert.ok(legalActions(game).some(action => action.type === 'play' && action.card === spell.uid && action.target === 'ally'));
});

function setup() {
  let n = 0;
  let game = createGame('hotseat', () => n++ % 2 ? 0 : 0.9, undefined,
    ['C01', 'C02', 'E07', 'S07', 'S08', 'S09', 'S10', 'S11', 'S12']);
  game.players.forEach(player => {
    player.hand.push(...player.deck.splice(0));
    Object.assign(player, { turns: 1, matter: 20, focus: 20 });
  });
  game.units = [makeUnit({ uid: 'ally', id: 'C02' }, 0, 6, 0), makeUnit({ uid: 'enemy', id: 'C01' }, 1, 12, 0)];
  game.phase = 'deploy'; game.active = 1;
  game = applyAction(game, { type: 'play', card: '1-E07-0', target: 'enemy' });
  game.active = 0;
  return game;
}

function cast(game: ReturnType<typeof setup>, id: string, target?: string) {
  const cards = game.players[0].hand.filter(card => card.id === id).map(card => card.uid);
  const action = legalActions(game).find(item => item.type === 'play' && cards.includes(item.card ?? '') && item.target === target);
  assert.ok(action, `missing ${id} target ${target}`);
  return applyAction(game, action, () => assert.fail('Spell must not roll'));
}

test('each cleanse requires and removes the allied status', () => {
  for (const [id, key] of [['S07', 'bleedOn'], ['S08', 'stunUntil']] as const) {
    let game = setup();
    game.units[0][key] = 2;
    game.units[1][key] = 2;
    game = cast(game, id, 'ally');
    assert.equal(game.units[0][key], undefined);
    assert.equal(game.units[1][key], 2);
    assert.ok(game.players[0].grave.some(card => card.id === id));
  }
  let game = setup(); game.players[0].delirium = 2; game.players[1].delirium = 2;
  game = cast(game, 'S09');
  assert.deepEqual(game.players.map(player => player.delirium), [0, 2]);
});

test('each attack spell uses ward once and applies after it has been spent', () => {
  for (const id of ['S10', 'S11', 'S12'] as const) {
    let game = setup();
    const before = structuredClone(game.units[1]);
    game = cast(game, id, 'enemy');
    assert.deepEqual(game.units[1], { ...before, statusShieldUsed: true });
    assert.deepEqual(game.log.at(-1), { text: 'Manta de Nemea previene el estado.', effectPrevented: true });
    assert.equal(mediumObservation(game).units[1].statusShieldUsed, true);
    game.players[0].hand.push({ uid: `0-${id}-1`, id });
    game = cast(game, id, 'enemy');
    if (id === 'S10') assert.equal(game.units[1].cell, 18);
    if (id === 'S11') assert.equal(game.units[1].stunUntil, 2);
    if (id === 'S12') assert.equal(game.units[1].bleedOn, 2);
  }
});

test('invalid printed Push cannot consume the ward', () => {
  let game = setup();
  game.units[0].card.id = 'N05';
  game.units.push(makeUnit({ uid: 'blocker', id: 'C01' }, 1, 18, 0));
  game.phase = 'combat';
  game = applyAction(game, { type: 'attack', unit: 'ally', target: 'enemy', attackType: 'physical' }, () => 0.6);
  assert.equal(game.pending, undefined);
  assert.equal(game.units[1].statusShieldUsed, undefined);
});

test('ward prevents Anclaje but not the attacker’s own Guardia', () => {
  for (const [id, effect] of [['N01', 'anchor'], ['N10', 'guard']] as const) {
    let game = setup(); game.units[0].card.id = id; game.phase = 'combat';
    game = applyAction(game, { type: 'attack', unit: 'ally', target: 'enemy', attackType: 'physical' }, () => 0.6);
    assert.ok(legalActions(game).some(action => action.effect === effect));
    game = applyAction(game, { type: 'effect', effect });
    assert.equal(game.units[1].statusShieldUsed, effect === 'anchor' ? true : undefined);
    assert.equal(game.units[1].printed?.anchor, undefined);
    if (effect === 'guard') assert.equal(game.units[0].printed?.guard, 2);
  }
});

test('immune or blocked attempts are illegal and leave ward, cards and RNG unchanged', () => {
  for (const [id, gear] of [['S10', 'E08'], ['S11', 'E24'], ['S12', 'E25'], ['S10', 'blocked']] as const) {
    const game = setup();
    if (gear === 'blocked') game.units.push(makeUnit({ uid: 'blocker', id: 'C01' }, 1, 18, 0));
    else game.units[1].extraEquipment = [{ uid: 'immunity', id: gear }];
    const before = structuredClone(game);
    assert.ok(!legalActions(game).some(action => action.card === `0-${id}-0` && action.target === 'enemy'));
    assert.throws(() => applyAction(game, { type: 'play', card: `0-${id}-0`, source: 0, target: 'enemy' }, () => assert.fail('Rejected action rolled')));
    assert.deepEqual(game, before);
  }
});

test('attack and spell share ward consumption and preserve damage and bot legality', () => {
  for (const first of ['attack', 'spell'] as const) {
    let game = setup();
    if (first === 'spell') game = cast(game, 'S11', 'enemy');
    game.phase = 'combat';
    game = applyAction(game, { type: 'attack', unit: 'ally', target: 'enemy', attackType: 'physical' }, () => 0.5);
    assert.equal(game.units[1].damage, 2);
    assert.equal(game.pending?.kind, 'effect');
    game = applyAction(game, { type: 'effect', effect: 'bleed' });
    assert.equal(game.units[1].bleedOn, first === 'spell' ? 2 : undefined);
    assert.equal(game.units[1].statusShieldUsed, true);
    if (first === 'attack') {
      assert.equal(game.log.at(-1)?.effectPrevented, true);
      game.phase = 'deploy'; game = cast(game, 'S11', 'enemy');
      assert.equal(game.units[1].stunUntil, 2);
    }
    for (const difficulty of BOT_DIFFICULTIES) {
      const action = chooseBotAction(game, difficulty.id, () => 0.5);
      assert.ok(legalActions(game).some(candidate => JSON.stringify(candidate) === JSON.stringify(action)));
    }
  }
});
