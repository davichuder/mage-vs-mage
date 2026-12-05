import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyAction, createGame, legalActions, makeUnit } from './engine.ts';
import { BOT_DIFFICULTIES, chooseBotAction, mediumObservation } from './bots.ts';
import { mediumUtility } from './bots/medium.ts';
import type { CardId } from './cards.ts';

function setup(defense: CardId, weapon?: CardId) {
  let n = 0;
  let game = createGame('hotseat', () => n++ % 2 ? 0 : 0.9, undefined, ['C02', 'C01', defense, ...(weapon ? [weapon] : [])]);
  game.phase = 'deploy';
  game.players.forEach(player => Object.assign(player, { matter: 20, focus: 20, turns: 1 }));
  game.units = [makeUnit({ uid: 'source', id: 'C02' }, 0, 6, 0), makeUnit({ uid: 'target', id: 'C01' }, 1, 12, 0)];
  game.active = 1;
  game = applyAction(game, { type: 'play', card: `1-${defense}-0`, target: 'target' });
  game.active = 0;
  if (weapon) game = applyAction(game, { type: 'play', card: `0-${weapon}-0`, target: 'source' });
  game.phase = 'combat';
  return game;
}
function hit(game: ReturnType<typeof setup>, ...faces: number[]) {
  let i = 0;
  return applyAction(game, { type: 'attack', unit: 'source', target: 'target', attackType: 'physical' }, () => (faces[i++] - 0.5) / 6);
}

test('Replica offers a guaranteed same-target second hit without another die', () => {
  let game = setup('E01', 'E05');
  game = hit(game, 1);
  const followUp = legalActions(game).find(action => action.type === 'attack' && action.target === 'target');
  assert.ok(followUp);
  const damage = game.units[1].damage;
  game = applyAction(game, followUp, () => assert.fail('Replica second hit must not roll'));
  assert.ok(game.units[1].damage > damage);
});

test('Replica offers a third hit while Ghost Dagger still deals damage', () => {
  let seed = 42;
  let game = createGame('hotseat', () =>
    ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32),
    undefined, ['C01', 'C01', 'E05', 'E18']);
  game.active = 0;
  game.phase = 'deploy';
  game.players.forEach(player => Object.assign(player, { matter: 12, focus: 12, turns: 2 }));
  game.units = [makeUnit({ uid: 'source', id: 'C01' }, 0, 6, 1), makeUnit({ uid: 'target', id: 'C01' }, 1, 12, 1)];
  for (const id of ['E05', 'E18']) game = applyAction(game, { type: 'play', card: `0-${id}-0`, target: 'source' });
  for (let i = 0; i < 2; i++) game = applyAction(game, { type: 'end' });
  game = hit(game, 2);
  game = applyAction(game, legalActions(game).find(action => action.type === 'attack')!, () => assert.fail('Replica second hit must not roll'));
  assert.equal(game.units.find(unit => unit.card.uid === 'target')?.damage, 4);
  const followUp = legalActions(game).find(action => action.type === 'attack');
  assert.ok(followUp);
  game = applyAction(game, followUp, () => 2.5 / 6);
  assert.equal(game.units.find(unit => unit.card.uid === 'target'), undefined);
  assert.equal(game.chain, undefined);
});

test('Planner can attack each new legal target with its own ordinary roll', () => {
  let game = setup('E01', 'E35');
  game.units.push(makeUnit({ uid: 'new', id: 'C01' }, 1, 7, 0), makeUnit({ uid: 'third', id: 'C01' }, 1, 0, 0));
  const attacks = () => legalActions(game).filter(action => action.type === 'attack');
  game = hit(game, 1);
  assert.deepEqual(attacks().map(action => action.target), ['new', 'third']);
  let rolls = 0;
  game = applyAction(game, attacks()[0], () => { rolls++; return 3.5 / 6; });
  assert.equal(rolls, 1);
  assert.equal(game.pending?.kind, 'effect');
  game = applyAction(game, { type: 'effect', effect: 'bleed' });
  assert.deepEqual(attacks().map(action => action.target), ['third']);
  game = applyAction(game, attacks()[0], () => { rolls++; return 5.5 / 6; });
  assert.equal(rolls, 2);
  assert.equal(game.units.find(unit => unit.card.uid === 'third')?.damage, 4);
  assert.equal(game.chain, undefined);
});

test('Planner opens on a hit and spends a dodged follow-up without cutting off new targets', () => {
  let game = setup('E23', 'E35');
  game.units.push(makeUnit({ uid: 'new', id: 'C01' }, 1, 7, 0));
  const avoidedOpening = hit(game, 2);
  assert.equal(avoidedOpening.pending, undefined);
  assert.equal(avoidedOpening.chain, undefined);
  assert.equal(avoidedOpening.units.find(unit => unit.card.uid === 'target')!.evadeUsed, true);

  game = setup('E01', 'E35');
  const newTarget = makeUnit({ uid: 'new', id: 'C01' }, 1, 7, 0);
  newTarget.equipment = { uid: 'veil', id: 'E23' };
  game.units.push(newTarget, makeUnit({ uid: 'third', id: 'C01' }, 1, 0, 0));
  game = hit(game, 2);
  const dodgeAction = legalActions(game).find(action => action.type === 'attack' && action.target === 'new')!;
  assert.ok(dodgeAction);
  let draws = 0;
  game = applyAction(game, dodgeAction, () => { draws++; return 3.5 / 6; });
  assert.equal(draws, 1);
  assert.equal(game.units.find(unit => unit.card.uid === 'new')!.damage, 0);
  assert.equal(game.units.find(unit => unit.card.uid === 'new')!.evadeUsed, true);
  assert.deepEqual(game.pending, { kind: 'chain', owner: 0, target: 'new' });
  assert.deepEqual(legalActions(game).filter(action => action.type === 'attack').map(action => action.target), ['third']);
  game = applyAction(game, legalActions(game).find(action => action.type === 'attack')!, () => 1.5 / 6);
  assert.equal(game.units.find(unit => unit.card.uid === 'third')!.damage, 2);
  assert.equal(game.chain, undefined);
});

test('Divine Mind requires a continuation roll before selecting a target', () => {
  let game = setup('E01', 'E20');
  game = hit(game, 1);
  assert.deepEqual(legalActions(game).map(action => action.type).sort(), ['finish-chain', 'roll-chain']);
});

test('mixed chains wait for the initial effect and expose detached legal bot choices', () => {
  let n = 0;
  let game = createGame('hotseat', () => n++ % 2 ? 0 : 0.9, undefined, ['C02', 'C01', 'E05', 'E20', 'E35']);
  game.phase = 'deploy';
  game.players.forEach(player => Object.assign(player, { matter: 20, focus: 20, turns: 1 }));
  game.units = [makeUnit({ uid: 'source', id: 'C02' }, 0, 6, 0), makeUnit({ uid: 'target', id: 'C01' }, 1, 12, 0), makeUnit({ uid: 'new', id: 'C01' }, 1, 7, 0)];
  for (const id of ['E05', 'E20', 'E35']) game = applyAction(game, { type: 'play', card: `0-${id}-0`, target: 'source' });
  game.phase = 'combat';
  game = hit(game, 4);
  assert.equal(game.pending?.kind, 'effect');
  game = applyAction(game, { type: 'effect', effect: 'bleed' });
  assert.deepEqual(legalActions(game).map(action => action.type), ['choose-chain', 'choose-chain', 'choose-chain', 'finish-chain']);
  const before = structuredClone(game);
  const view = mediumObservation(game);
  view.chain!.repeats = 99;
  assert.deepEqual(game, before);
  for (const difficulty of BOT_DIFFICULTIES) {
    const choice = chooseBotAction(game, difficulty.id, () => 0.5);
    assert.ok(legalActions(game).some(action => JSON.stringify(action) === JSON.stringify(choice)), difficulty.id);
  }
  game = applyAction(game, { type: 'choose-chain', choice: 'E35' });
  assert.deepEqual(legalActions(game).filter(action => action.type === 'attack').map(action => action.target), ['new']);
  game = applyAction(game, legalActions(game).find(action => action.type === 'attack')!, () => 0);
  assert.equal(game.chain, undefined);
});

test('Divine Mind keeps its original threshold, reuses the die and forbids revisiting targets', () => {
  let game = setup('E01', 'E20');
  game.units.push(makeUnit({ uid: 'new', id: 'C01' }, 1, 7, 0), makeUnit({ uid: 'third', id: 'C01' }, 1, 0, 0));
  game = hit(game, 4);
  game = applyAction(game, { type: 'effect', effect: 'bleed' });
  const failed = applyAction(game, { type: 'roll-chain' }, () => 2.5 / 6);
  assert.equal(failed.chain, undefined);
  game = applyAction(game, { type: 'roll-chain' }, () => 3.5 / 6);
  game = applyAction(game, legalActions(game).find(action => action.target === 'target')!, () => assert.fail('Continuation die must be reused'));
  assert.equal(game.units.find(unit => unit.card.uid === 'target')!.damage, 3);
  game = applyAction(game, { type: 'roll-chain' }, () => 3.5 / 6);
  game = applyAction(game, legalActions(game).find(action => action.target === 'new')!, () => assert.fail('Continuation die must be reused'));
  assert.equal(game.pending?.kind, 'effect');
  game = applyAction(game, { type: 'effect', effect: 'bleed' });
  game = applyAction(game, { type: 'roll-chain' }, () => 3.5 / 6);
  assert.deepEqual(legalActions(game).filter(action => action.type === 'attack').map(action => action.target), ['new', 'third']);
});

test('Ouroboros owner resolves recovery before a Planner continuation', () => {
  let game = setup('E21', 'E35');
  game.units[1].damage = 4;
  game.units.push(makeUnit({ uid: 'new', id: 'C01' }, 1, 7, 0));
  game = hit(game, 1);
  assert.equal(game.pending?.kind, 'recover');
  assert.equal(game.pending?.owner, 1);
  game = applyAction(game, { type: 'recover', card: 'target' });
  assert.equal(game.pending?.kind, 'chain');
  assert.equal(game.pending?.owner, 0);
  assert.ok(legalActions(game).some(action => action.type === 'attack' && action.target === 'new'));
});

test('Ouroboros offers the exact fallen creature and equipment for recovery', () => {
  for (const selected of ['target', '1-E21-0']) {
    let game = setup('E21');
    game.units[1].damage = 4;
    game = hit(game, 1);
    assert.equal(game.pending?.kind, 'recover');
    assert.deepEqual(legalActions(game), [
      { type: 'recover', card: 'target' },
      { type: 'recover', card: '1-E21-0' },
    ]);
    game = applyAction(game, { type: 'recover', card: selected }, () => assert.fail('Recovery must not roll'));
    assert.ok(game.players[1].hand.some(card => card.uid === selected));
    const other = selected === 'target' ? '1-E21-0' : 'target';
    assert.ok(game.players[1].grave.some(card => card.uid === other));
  }
});

test('Ouroboros conserves mixed fallen cards and exposes detached legal bot choices', () => {
  for (const selected of ['target', '1-E21-0', '1-E01-0', '1-H02-0']) {
    let n = 0;
    let game = createGame('hotseat', () => n++ % 2 ? 0 : 0.9, undefined, ['C02', 'H01', 'E21', 'E01', 'H02']);
    game.phase = 'deploy';
    game.players.forEach(player => Object.assign(player, { matter: 20, focus: 20, turns: 1 }));
    game.units = [makeUnit({ uid: 'source', id: 'C02' }, 0, 6, 0), makeUnit({ uid: 'target', id: 'H01' }, 1, 12, 0)];
    game.active = 1;
    for (const card of ['1-E21-0', '1-E01-0', '1-H02-0']) game = applyAction(game, { type: 'play', card, target: 'target' });
    game.active = 0; game.phase = 'combat'; game.units[1].damage = 2;
    game = hit(game, 1);
    const actions = legalActions(game);
    assert.deepEqual(actions.map(action => action.card), ['target', '1-E21-0', '1-E01-0', '1-H02-0']);
    const before = structuredClone(game);
    assert.throws(() => applyAction(game, { type: 'recover', card: 'invalid' }, () => assert.fail('Rejected action rolled')));
    assert.deepEqual(game, before);
    const observation = mediumObservation(game);
    observation.pending!.cards![0].uid = 'changed';
    assert.deepEqual(game, before);
    const freeze = (value: object): void => {
      Object.freeze(value);
      for (const child of Object.values(value)) if (child && typeof child === 'object' && !Object.isFrozen(child)) freeze(child);
    };
    freeze(game);
    for (const difficulty of BOT_DIFFICULTIES) {
      const choice = chooseBotAction(game, difficulty.id, () => 0.5);
      assert.ok(actions.some(action => JSON.stringify(action) === JSON.stringify(choice)), difficulty.id);
      assert.deepEqual(game, before);
    }
    game = applyAction(game, { type: 'recover', card: selected });
    assert.ok(game.players[1].hand.some(card => card.uid === selected));
    const hybrids = ['target', '1-H02-0'].filter(uid => uid !== selected);
    for (const uid of hybrids) {
      assert.equal(game.pending?.kind, 'reincarnate');
      if (game.pending?.kind === 'reincarnate') assert.equal(game.pending.card.uid, uid);
      if (selected === '1-E21-0' && uid === 'target') {
        const { matter, focus } = game.players[1];
        game = applyAction(game, { type: 'reincarnate', choice: 'yes' }, () => 0.5);
        assert.equal(game.players[1].matter, matter - 1);
        assert.equal(game.players[1].focus, focus - 1);
        assert.equal(game.players[1].deck.slice(-3).filter(card => card.uid === uid).length, 1);
        assert.equal([...game.players[1].hand, ...game.players[1].grave].filter(card => card.uid === uid).length, 0);
        continue;
      }
      game = applyAction(game, { type: 'reincarnate', choice: 'no' });
    }
    for (const uid of ['target', '1-E21-0', '1-E01-0', '1-H02-0'].filter(uid => uid !== selected && !(selected === '1-E21-0' && uid === 'target'))) {
      assert.equal(game.players[1].grave.filter(card => card.uid === uid).length, 1);
    }
  }
});

test('Ouroboros does not trigger on False Promise rescue', () => {
  const game = setup('E21');
  game.units[1].damage = 4;
  game.units[1].printed = { 'false-promise': 2 };
  const next = hit(game, 1);
  assert.notEqual(next.pending?.kind, 'recover');
  assert.ok(next.units.some(unit => unit.card.uid === 'target'));
});

test('terminal Projection sends every fallen Ouroboros card to its owner grave', () => {
  let n = 0;
  let game = createGame('hotseat', () => n++ % 2 ? 0 : 0.9, undefined, ['C02', 'H01', 'E21', 'H02', 'H03']);
  game.phase = 'deploy';
  game.players.forEach(player => Object.assign(player, { matter: 20, focus: 20, turns: 1 }));
  game.units = [makeUnit({ uid: 'target', id: 'H01' }, 1, 12, 0)];
  game.active = 1;
  for (const card of ['1-E21-0', '1-H02-0']) game = applyAction(game, { type: 'play', card, target: 'target' });
  game.active = 0; game.players[1].sanity = 2; game.units[0].damage = 1;
  const action = legalActions(game).find(item => item.type === 'play' && item.card === '0-H03-0' && item.target === 'target');
  assert.ok(action);
  game = applyAction(game, action);
  assert.equal(game.phase, 'finished');
  assert.equal(game.pending, undefined);
  for (const uid of ['target', '1-E21-0', '1-H02-0']) assert.equal(game.players[1].grave.filter(card => card.uid === uid).length, 1);
});

test('cascading Ouroboros deaths resolve in FIFO owner order', () => {
  let n = 0;
  let game = createGame('hotseat', () => n++ % 2 ? 0 : 0.9, undefined, ['C02', 'C01', 'E21', 'E34']);
  game.phase = 'deploy';
  game.players.forEach(player => Object.assign(player, { matter: 20, focus: 20, turns: 1 }));
  game.units = [makeUnit({ uid: 'source', id: 'C02' }, 0, 6, 0), makeUnit({ uid: 'first', id: 'C01' }, 1, 12, 0), makeUnit({ uid: 'second', id: 'C01' }, 0, 13, 0)];
  game.active = 1;
  for (const card of ['1-E21-0', '1-E34-0']) game = applyAction(game, { type: 'play', card, target: 'first' });
  game.active = 0;
  game = applyAction(game, { type: 'play', card: '0-E21-0', target: 'second' });
  game.units[1].damage = 4; game.units[2].damage = 4; game.phase = 'combat';
  game = applyAction(game, { type: 'attack', unit: 'source', target: 'first', attackType: 'physical' }, () => 0);
  assert.equal(game.pending?.owner, 1);
  game = applyAction(game, { type: 'recover', card: 'first' });
  assert.equal(game.pending?.kind, 'recover');
  assert.equal(game.pending?.owner, 0);
  game = applyAction(game, { type: 'recover', card: 'second' });
  assert.equal(game.pending?.kind, 'reincarnate');
  assert.equal(game.pending?.owner, 1);
  game = applyAction(game, { type: 'reincarnate', choice: 'no' });
  assert.equal(game.pending, undefined);
  for (const [owner, uid] of [[1, 'first'], [1, '1-E21-0'], [1, '1-E34-0'], [0, 'second'], [0, '0-E21-0']] as const) {
    assert.equal([...game.players[owner].hand, ...game.players[owner].grave].filter(card => card.uid === uid).length, 1);
  }
});

test('Teleporter rolls once on entering Maneuver and only success avoids opportunity', () => {
  for (const face of [1, 3, 4, 6]) {
    let game = setup('E15', 'E15');
    game.phase = 'deploy';
    let calls = 0;
    game = applyAction(game, { type: 'end' }, () => { calls++; return (face - 0.5) / 6; });
    assert.equal(calls, 1);
    assert.equal(game.phase, 'move');
    assert.deepEqual(game.lastRoll?.values, [face]);
    assert.match(game.lastRoll?.label ?? '', /^Teletransportador:/);
    assert.equal(mediumObservation(game).units[0].astralReady, face >= 4);
    assert.equal(mediumObservation(game).units[1].astralReady, undefined);
    const moves = legalActions(game).filter(action => action.type === 'move');
    assert.equal(moves.some(action => action.cell === 17), face >= 4);
    const move = moves.find(action => action.cell === (face >= 4 ? 17 : 7));
    assert.ok(move);
    game = applyAction(game, move, () => assert.fail('Movement must not reroll Teleporter'));
    assert.equal(game.pending?.kind, face >= 4 ? undefined : 'opportunity');
    assert.equal(game.units[0].cell, face >= 4 ? 17 : 6);
  }
});

test('ineligible Teleporter bearers keep their normal movement without rolling', () => {
  for (const skip of ['anchor', 'stun', 'astral'] as const) {
    const game = setup('E03', 'E15');
    const unit = game.units[0];
    if (skip === 'anchor') unit.printed = { anchor: 2 };
    else if (skip === 'stun') unit.stunUntil = 2;
    else unit.card.id = 'M01';
    game.phase = 'deploy';
    const next = applyAction(game, { type: 'end' }, () => assert.fail(`Ineligible bearer rolled: ${skip}`));
    assert.equal(mediumObservation(next).units[0].astralReady, undefined);
    assert.equal(legalActions(next).some(action => action.type === 'move' && action.cell === 17), skip === 'astral');
  }
});

test('Teleporter readiness clears at the next own turn, not the opponent turn', () => {
  for (const face of [3, 4]) {
    const start = setup('E15', 'E15');
    start.phase = 'deploy';
    const uid = start.units[0].card.uid;
    const end = { type: 'end' } as const;
    const finish = (game: typeof start) => {
      game.phase = 'discard';
      game.players[game.active].hand = [];
      game = applyAction(game, end, () => assert.fail('Turn end must not roll Teleporter'));
      assert.equal(game.phase, 'end-turn');
      return applyAction(game, end, () => assert.fail('Turn end must not roll Teleporter'));
    };
    const bearer = (game: typeof start) => game.units.find(unit => unit.card.uid === uid)!;
    const opponent = finish(applyAction(start, end, () => (face - 0.5) / 6));
    assert.notEqual(opponent.active, start.active);
    assert.equal(bearer(opponent).astralReady, face >= 4);
    const ownTurn = finish(opponent);
    assert.equal(ownTurn.active, start.active);
    assert.equal(Object.hasOwn(bearer(ownTurn), 'astralReady'), false);
  }
});

test('kill spirits reward actual enemy deaths and not Crown or False Promise rescues', () => {
  for (const [gear, expected] of [['E04', [13, 12]], ['E19', [12, 13]], ['E32', [13, 13]]] as const) {
    let game = setup('E17', gear);
    Object.assign(game.players[0], { health: 12, sanity: 12 });
    game.units[1].damage = 4;
    game.units[1].printed = { 'false-promise': 2 };
    game = hit(game, 1);
    assert.deepEqual([game.players[0].health, game.players[0].sanity], [12, 12], gear);
    game.units[0].attacked = false;
    game = hit(game, 1);
    assert.deepEqual([game.players[0].health, game.players[0].sanity], [12, 12], gear);
    game.units[0].attacked = false;
    game = hit(game, 1);
    assert.deepEqual([game.players[0].health, game.players[0].sanity], expected, gear);
    assert.equal(game.units.some(unit => unit.card.uid === 'target'), false);
  }
});

test('death blood restores its owner only on death, including lower bars and cap', () => {
  for (const [gear, health, sanity, expected] of [
    ['E11', 12, 12, [13, 12]], ['E22', 12, 12, [12, 13]],
    ['E36', 12, 12, [13, 13]], ['E36', 10, 12, [12, 12]],
    ['E36', 12, 10, [12, 12]], ['E36', 20, 20, [20, 20]],
  ] as const) {
    let game = setup(gear);
    Object.assign(game.players[1], { health, sanity });
    game.units[1].damage = 4;
    game = hit(game, 1);
    assert.deepEqual([game.players[1].health, game.players[1].sanity], expected, gear);
    const occurrences = [...game.players[1].grave, ...game.reincarnations.map(item => item.card), ...(game.pending?.kind === 'reincarnate' ? [game.pending.card] : [])];
    assert.equal(occurrences.filter(card => card.uid === `1-${gear}-0`).length, 1);
  }
});

test('kill spirits reward real opportunity kills', () => {
  for (const [gear, expected] of [['E04', [13, 12]], ['E19', [12, 13]], ['E32', [13, 13]]] as const) {
    let game = setup('E03', gear);
    Object.assign(game.players[0], { health: 12, sanity: 12 });
    game.units[1].damage = 4;
    game.active = 1; game.phase = 'move';
    const move = legalActions(game).find(action => action.type === 'move' && action.unit === 'target')!;
    game = applyAction(game, move);
    const opportunity = legalActions(game).find(action => action.type === 'opportunity' && action.unit === 'source')!;
    assert.ok(opportunity);
    game = applyAction(game, opportunity, () => 0.5);
    assert.equal(game.units.some(unit => unit.card.uid === 'target'), false);
    assert.deepEqual([game.players[0].health, game.players[0].sanity], expected, gear);
  }
});

test('grenade cascades orthogonally without rewarding collateral or damaging diagonals', () => {
  let game = setup('E34', 'E04');
  Object.assign(game.players[0], { health: 12, sanity: 12 });
  game.units[1].damage = 4;
  const ally = makeUnit({ uid: 'ally', id: 'C01' }, 0, 13, 0);
  ally.damage = 4;
  ally.equipment = { uid: 'grenade2', id: 'E34' };
  const chain = makeUnit({ uid: 'chain', id: 'C01' }, 1, 14, 0);
  chain.damage = 4;
  const diagonal = makeUnit({ uid: 'diagonal', id: 'C01' }, 1, 19, 0);
  game.units.push(ally, chain, diagonal);
  game = hit(game, 1);
  assert.equal(game.units.some(unit => unit.card.uid === 'ally'), false);
  assert.equal(game.units.some(unit => unit.card.uid === 'chain'), false);
  assert.equal(game.units.find(unit => unit.card.uid === 'diagonal')?.damage, 1);
  assert.equal(game.units.find(unit => unit.card.uid === 'source')?.damage, 1);
  assert.deepEqual([game.players[0].health, game.players[0].sanity], [13, 12]);
});

test('Pishacha restores the lower bar and caps both bars', () => {
  for (const [health, sanity, expected] of [[10, 12, [12, 12]], [12, 10, [12, 12]], [20, 20, [20, 20]]] as const) {
    let game = setup('E03', 'E32');
    Object.assign(game.players[0], { health, sanity });
    game.units[1].damage = 4;
    game = hit(game, 1);
    assert.deepEqual([game.players[0].health, game.players[0].sanity], expected);
  }
});

test('death blood and grenade wait for actual death and grenade respects rescue and diagonals', () => {
  let game = setup('E34');
  game.units[1].extraEquipment = [{ uid: 'blood', id: 'E11' }, { uid: 'crown', id: 'E17' }];
  game.units[1].printed = { 'false-promise': 2 };
  game.units[1].damage = 4;
  game.players[1].health = 12;
  const diagonal = makeUnit({ uid: 'diagonal', id: 'C01' }, 1, 19, 0);
  const neighbor = makeUnit({ uid: 'neighbor', id: 'C01' }, 1, 13, 0);
  neighbor.damage = 4;
  neighbor.equipment = { uid: 'neighbor-crown', id: 'E17' };
  const promised = makeUnit({ uid: 'promised', id: 'C01' }, 0, 18, 0);
  promised.damage = 4;
  promised.printed = { 'false-promise': 2 };
  game.units.push(diagonal, neighbor, promised);
  game = hit(game, 1);
  assert.equal(game.players[1].health, 12);
  assert.equal(game.units.find(unit => unit.card.uid === 'neighbor')?.damage, 4);
  game.units[0].attacked = false;
  game = hit(game, 1);
  assert.equal(game.players[1].health, 12);
  game.units[0].attacked = false;
  game = hit(game, 1);
  assert.equal(game.players[1].health, 13);
  assert.equal(game.units.find(unit => unit.card.uid === 'diagonal')?.damage, 0);
  assert.equal(game.units.find(unit => unit.card.uid === 'neighbor')?.damage, 4);
  assert.equal(game.units.find(unit => unit.card.uid === 'neighbor')?.equipment, undefined);
  assert.equal(game.players[1].grave.filter(card => card.uid === 'neighbor-crown').length, 1);
  assert.equal(game.units.find(unit => unit.card.uid === 'promised')?.damage, 4);
  assert.equal(game.units.find(unit => unit.card.uid === 'promised')?.printed?.doomed, 2);
});

test('a transferred grenade kill does not produce a phantom direct kill reward', () => {
  let game = setup('E34', 'E04');
  Object.assign(game.players[0], { health: 12, sanity: 12 });
  game.units[1].damage = 4;
  game.units[1].printed = { scapegoat: 2 };
  const recipient = makeUnit({ uid: 'recipient', id: 'C01' }, 1, 18, 0);
  recipient.damage = 4;
  recipient.equipment = { uid: 'grenade', id: 'E34' };
  game.units.push(recipient);
  game = hit(game, 1);
  assert.equal(game.units.some(unit => unit.card.uid === 'target'), false);
  assert.deepEqual([game.players[0].health, game.players[0].sanity], [12, 12]);
  assert.equal(game.players[1].grave.filter(card => card.uid === 'target').length, 1);
});

test('a transfer grenade does not log a direct hit on the removed target', () => {
  let game = setup('E14', 'E04');
  game.units[1] = { ...game.units[1], card: { uid: 'target', id: 'N19' }, damage: 2 };
  const recipient = makeUnit({ uid: 'recipient', id: 'C03' }, 1, 13, 0);
  recipient.damage = 1;
  recipient.equipment = { uid: 'grenade', id: 'E34' };
  game.units.push(recipient, makeUnit({ uid: 'decoy', id: 'C01' }, 0, 18, 0));
  game.active = 1;
  game = applyAction(game, { type: 'attack', unit: 'target', target: 'decoy', attackType: 'physical' }, () => 3.5 / 6);
  game = applyAction(game, { type: 'effect', effect: 'knights-promise' });

  game.active = 0;
  game.players[0].health = 12;
  const logStart = game.log.length;
  const result = hit(game, 1);
  const entries = result.log.slice(logStart).map(entry => entry.text);
  assert.ok(!result.units.some(unit => unit.card.uid === 'target'));
  assert.equal(result.players[0].health, 12);
  assert.equal(result.units.find(unit => unit.card.uid === 'source')?.damage, 0);
  assert.ok(entries.includes('Cerbero es destruido.'));
  assert.ok(!entries.some(text => text.endsWith(' de daño a Cerbero.')));
});

test('Thorn Plate reflects one damage after surviving an ordinary hit', () => {
  const game = hit(setup('E10'), 1);
  assert.equal(game.units.find(unit => unit.card.uid === 'target')?.damage, 2);
  assert.equal(game.units.find(unit => unit.card.uid === 'source')?.damage, 1);
});

test('Vengeful Souls reflects lethal attack damage', () => {
  const game = setup('E14');
  game.units[1].damage = 4;
  const result = hit(game, 1);
  assert.equal(result.units.some(unit => unit.card.uid === 'target'), false);
  assert.equal(result.units.find(unit => unit.card.uid === 'source')?.damage, 2);
});

test('Vampire Fangs heals the attacker after ordinary attack damage', () => {
  const game = setup('E03', 'E28');
  game.units[0].damage = 2;
  const result = hit(game, 1);
  assert.equal(result.units.find(unit => unit.card.uid === 'target')?.damage, 1);
  assert.equal(result.units.find(unit => unit.card.uid === 'source')?.damage, 1);
});

test('Piercing Arrow hits the enemy immediately behind the primary', () => {
  const game = setup('E03', 'E33');
  game.units.push(makeUnit({ uid: 'behind', id: 'C01' }, 1, 18, 0));
  const result = hit(game, 1);
  assert.equal(result.units.find(unit => unit.card.uid === 'target')?.damage, 1);
  assert.equal(result.units.find(unit => unit.card.uid === 'behind')?.damage, 2);
});

test('Thorn Plate requires surviving positive damage; reflection does not recurse', () => {
  let game = setup('E10');
  game.units[0].extraEquipment = [{ uid: 'thorn', id: 'E10' }];
  game.units[1].printed = { guard: 2 };
  game.units[1].extraEquipment = [{ uid: 'armor', id: 'E03' }];
  game = hit(game, 1);
  assert.equal(game.units[0].damage, 0);
  game.units[0].attacked = false;
  game.units[1].damage = 4;
  game = hit(game, 1);
  assert.equal(game.units.some(unit => unit.card.uid === 'target'), false);
  assert.equal(game.units[0].damage, 0);
});

test('Vengeful Souls does not reflect through Crown or False Promise, but does on actual death', () => {
  let game = setup('E14');
  game.units[1].extraEquipment = [{ uid: 'crown', id: 'E17' }];
  game.units[1].printed = { 'false-promise': 2 };
  game.units[1].damage = 4;
  game = hit(game, 1);
  assert.equal(game.units[0].damage, 0);
  game.units[0].attacked = false;
  game = hit(game, 1);
  assert.equal(game.units[0].damage, 0);
  game.units[0].attacked = false;
  game = hit(game, 1);
  assert.equal(game.units.some(unit => unit.card.uid === 'target'), false);
  assert.equal(game.units[0].damage, 2);
});

test('Fangs heals on transferred damage but not zero damage or a killing reflection', () => {
  let game = setup('E03', 'E28');
  game.units[0].damage = 1;
  game.units[1].printed = { guard: 2 };
  game = hit(game, 1);
  assert.equal(game.units[0].damage, 1);
  game.units[0].attacked = false;
  game.units[1].printed = { scapegoat: 2 };
  game.units.push(makeUnit({ uid: 'recipient', id: 'C01' }, 1, 18, 0));
  game = hit(game, 1);
  assert.equal(game.units.find(unit => unit.card.uid === 'recipient')?.damage, 1);
  assert.equal(game.units[0].damage, 0);
  game.units[0].attacked = false;
  game.units[0].damage = 2;
  game.units[1].extraEquipment = [{ uid: 'thorn', id: 'E10' }];
  game = hit(game, 1);
  assert.equal(game.units.some(unit => unit.card.uid === 'source'), false);
});

test('Piercing Arrow continues after a primary dodge and uses the secondary defenses without another attack die', () => {
  let game = setup('E23', 'E33');
  const behind = makeUnit({ uid: 'behind', id: 'C01' }, 1, 18, 0);
  behind.equipment = { uid: 'armor', id: 'E03' };
  game.units.push(behind);
  let calls = 0;
  game = applyAction(game, { type: 'attack', unit: 'source', target: 'target', attackType: 'physical' }, () => { calls++; return 0.6; });
  assert.equal(calls, 1);
  assert.equal(game.units.find(unit => unit.card.uid === 'target')?.evadeUsed, true);
  assert.equal(game.units.find(unit => unit.card.uid === 'behind')?.damage, 1);
  assert.equal(game.pending, undefined);
});

test('Fangs heals from mage damage and not from an evaded attack', () => {
  let game = setup('E23', 'E28');
  game.units[0].damage = 2;
  game = hit(game, 1);
  assert.equal(game.units[0].damage, 2);
  game.units = game.units.filter(unit => unit.card.uid !== 'target');
  game.units[0].cell = 18;
  game.units[0].attacked = false;
  const action = legalActions(game).find(item => item.type === 'attack' && item.target === 'mage-1')!;
  assert.ok(action);
  const health = game.players[1].health;
  game = applyAction(game, action, () => 0);
  assert.equal(game.players[1].health, health - 2);
  assert.equal(game.units[0].damage, 1);
});

test('Piercing Arrow respects secondary evasion and does not add a secondary status', () => {
  let game = setup('E03', 'E33');
  const behind = makeUnit({ uid: 'behind', id: 'C01' }, 1, 18, 0);
  behind.equipment = { uid: 'veil', id: 'E23' };
  game.units.push(behind);
  game = hit(game, 4);
  assert.equal(game.units.find(unit => unit.card.uid === 'behind')?.damage, 0);
  assert.equal(game.units.find(unit => unit.card.uid === 'behind')?.evadeUsed, true);
  assert.equal(game.pending?.kind, 'effect');
  if (game.pending?.kind === 'effect') assert.equal(game.pending.target, 'target');
});

test('long-range Piercing Arrow uses one mental critical discard', () => {
  let game = setup('E09', 'E33');
  const equipment = game.units[0].equipment;
  game.units[0] = makeUnit({ uid: 'source', id: 'M02' }, 0, 0, 0);
  game.units[0].equipment = equipment;
  game.units[0].extraEquipment = [{ uid: 'steel', id: 'E02' }];
  game.units.push(makeUnit({ uid: 'behind', id: 'C01' }, 1, 18, 0));
  game.players[1].hand = [{ uid: 'high', id: 'H01' }, { uid: 'low', id: 'C01' }];
  const action = legalActions(game).find(item => item.type === 'attack' && item.unit === 'source' && item.target === 'target' && item.attackType === 'mental');
  assert.ok(action);
  let calls = 0;
  game = applyAction(game, action, () => calls++ === 0 ? 0.95 : 0);
  assert.equal(calls, 2);
  assert.deepEqual(['target', 'behind'].map(uid => game.units.find(unit => unit.card.uid === uid)?.damage), [3, 3]);
  assert.deepEqual(game.players[1].hand, [{ uid: 'low', id: 'C01' }]);
  assert.equal(game.pending, undefined);
});

test('Veil avoids one ordinary hit including status and preserves Guard and bloodlust consumption', () => {
  let game = setup('E23');
  game.units[1].printed = { guard: 2 }; game.units[0].printed = { bloodlust: 2 };
  game = hit(game, 4);
  assert.equal(game.units[1].damage, 0); assert.equal(game.units[1].evadeUsed, true);
  assert.equal(game.units[1].printed?.guard, 2); assert.equal(game.units[0].printed?.bloodlust, undefined);
  assert.equal(game.pending, undefined); assert.equal(mediumObservation(game).units[1].evadeUsed, true);
  game.units[0].attacked = false;
  game = hit(game, 1); assert.equal(game.units[1].damage, 1);
});

test('Hiisi strictly beats the attack die and spends four attempts per game turn', () => {
  let game = setup('E30');
  for (const [attack, defense, damage] of [[3, 3, 2], [3, 4, 0], [1, 1, 2], [1, 2, 0], [1, 6, 2]] as const) {
    game.units[0].attacked = false; game.units[1].damage = 0;
    game = hit(game, attack, defense);
    assert.equal(game.units[1].damage, damage);
    game.pending = undefined;
  }
  assert.equal(game.units[1].evadeAttempts, 4);
  assert.equal(mediumObservation(game).units[1].evadeAttempts, 4);
  game.phase = 'discard'; game.players[0].hand = [];
  game = applyAction(game, { type: 'end' }, () => 0);
  assert.equal(game.phase, 'end-turn');
  game = applyAction(game, { type: 'end' }, () => 0);
  assert.equal(game.units[1].evadeAttempts, undefined);
});

test('medium uses public Veil consumption when scoring an attack', () => {
  const game = setup('E23');
  const view = mediumObservation(game);
  const action = view.actions.find(action => action.type === 'attack' && action.target === 'target')!;
  const protectedScore = mediumUtility(action, view);
  view.units[1].evadeUsed = true;
  assert.ok(mediumUtility(action, view) > protectedScore);
  assert.equal(game.units[1].evadeUsed, undefined);
});

test('Needle bypasses evasion but not armor or Guard; Spear can be evaded', () => {
  let needle = setup('E30', 'E13');
  needle.units[1].printed = { guard: 2 };
  needle.units[1].extraEquipment = [{ uid: 'armor', id: 'E03' }];
  let calls = 0;
  needle = applyAction(needle, { type: 'attack', unit: 'source', target: 'target', attackType: 'physical' }, () => { calls++; return 0; });
  assert.equal(calls, 1); assert.equal(needle.units[1].evadeAttempts, undefined); assert.equal(needle.units[1].damage, 0);
  assert.equal(needle.units[1].printed?.guard, undefined);
  const spear = hit(setup('E23', 'E06'), 1);
  assert.equal(spear.units[1].damage, 0); assert.equal(spear.units[1].evadeUsed, true);
});

test('Hiisi can avoid opportunity hits but Veil cannot', () => {
  for (const gear of ['E23', 'E30'] as const) {
    let game = setup(gear);
    game.active = 1; game.phase = 'move';
    const move = legalActions(game).find(action => action.type === 'move' && action.unit === 'target')!;
    game = applyAction(game, move);
    let i = 0; const faces = [3, 4];
    game = applyAction(game, { type: 'opportunity', unit: 'source' }, () => (faces[i++] - 0.5) / 6);
    assert.equal(game.units[1].damage, gear === 'E23' ? 1 : 0);
    assert.equal(game.units[1].evadeUsed, undefined);
    assert.equal(game.units[1].evadeAttempts, gear === 'E30' ? 1 : undefined);
  }
});

test('Needle bypasses Hiisi on opportunity without spending a defense roll', () => {
  let game = setup('E30', 'E13');
  game.active = 1;
  game.phase = 'move';
  const move = legalActions(game).find(action => action.type === 'move' && action.unit === 'target')!;
  game = applyAction(game, move);
  const opportunity = legalActions(game).find(action => action.type === 'opportunity')!;
  let calls = 0;
  // Attack 3; an erroneous defense roll would be 6.
  game = applyAction(game, opportunity, () => {
    calls++;
    return calls === 1 ? 0.4 : 0.99;
  });
  assert.equal(calls, 1);
  assert.equal(game.units[1].damage, 1);
  assert.equal(game.units[1].evadeAttempts, undefined);
  assert.equal(game.units[1].cell, move.cell);
});

test('Crown consumes its exact UID before False Promise, preserving other slots and effective RES', () => {
  let game = setup('E17');
  game.units[1].extraEquipment = [{ uid: 'core', id: 'E09' }, { uid: 'heart', id: 'E29' }];
  game.units[1].resPenalty = 7;
  game.units[1].printed = { 'false-promise': 2, guard: 2 };
  game = hit(game, 1);
  assert.equal(game.units[1].damage, 0);
  assert.equal(game.units[1].resPenalty, 6);
  assert.deepEqual(game.units[1].extraEquipment?.map(item => item.uid), ['core', 'heart']);
  assert.deepEqual(game.players[1].grave.filter(card => card.id === 'E17').map(card => card.uid), ['1-E17-0']);
  assert.equal(game.units[1].printed?.['false-promise'], 2);
  game.units[0].attacked = false;
  game = hit(game, 1);
  assert.equal(game.units[1].printed?.doomed, 2);
  game.units[0].attacked = false;
  game = hit(game, 1);
  assert.equal(game.units.some(unit => unit.card.uid === 'target'), false);
});

test('a Condenada creature cannot be rescued by a newly equipped Crown', () => {
  let game = setup('E17');
  game.units[1].printed = { doomed: 2 };
  game.units[1].damage = 4;
  game = hit(game, 1);
  assert.equal(game.units.some(unit => unit.card.uid === 'target'), false);
  assert.equal(game.players[1].grave.filter(card => card.uid === '1-E17-0').length, 1);
});

test('Crown in an extra slot rescues from lethal opportunity without losing the other item', () => {
  let game = setup('E17');
  const target = game.units[1];
  target.extraEquipment = [target.equipment!];
  target.equipment = { uid: 'core', id: 'E09' };
  target.damage = 6;
  game.active = 1; game.phase = 'move';
  const move = legalActions(game).find(action => action.type === 'move' && action.unit === 'target')!;
  game = applyAction(game, move);
  game = applyAction(game, { type: 'opportunity', unit: 'source' }, () => 0.5);
  assert.equal(game.units[1].damage, 6);
  assert.equal(game.units[1].equipment?.uid, 'core');
  assert.deepEqual(game.units[1].extraEquipment, []);
  assert.equal(game.players[1].grave.filter(card => card.uid === '1-E17-0').length, 1);
});

test('Proyección spends Crown without reincarnation until the hybrid actually dies', () => {
  let game = setup('E17');
  game.units[1].card.id = 'H01';
  game.units[1].damage = 1;
  game.phase = 'deploy';
  game.players[0].hand.push({ uid: 'projection', id: 'H03' });
  game = applyAction(game, { type: 'play', card: 'projection', source: 0, target: 'target' });
  assert.equal(game.units[1].damage, 2);
  assert.equal(game.units[1].equipment, undefined);
  assert.equal(game.pending, undefined);
  assert.deepEqual(game.reincarnations, []);
  const crown = [{ uid: '1-E17-0', id: 'E17' }];
  assert.deepEqual(game.players[1].grave, crown);
  game.phase = 'combat';
  game = hit(game, 1);
  assert.deepEqual(game.pending, { kind: 'reincarnate', owner: 1, card: { uid: 'target', id: 'H01' } });
  const { matter, focus } = game.players[1];
  game = applyAction(game, { type: 'reincarnate', choice: 'yes' }, () => 0);
  assert.deepEqual(game.players[1].deck.at(-1), { uid: 'target', id: 'H01' });
  assert.deepEqual(game.players[1].grave, crown);
  assert.deepEqual([game.players[1].matter, game.players[1].focus], [matter - 1, focus - 1]);
});
