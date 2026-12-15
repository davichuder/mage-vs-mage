import test from 'node:test';
import assert from 'node:assert/strict';
import { makeDeck } from './cards.ts';
import type { CardId } from './cards.ts';
import { CARD_BY_ID } from './catalog.ts';
import { applyAction, createGame, legalActions, makeUnit, remainingRes } from './engine.ts';
import type { Action, Game } from './engine.ts';

const ids = ['C05', 'C06', 'C09', 'C10', 'C11', 'C12', 'M05', 'M06', 'M09', 'M10', 'M11', 'M12', 'H04', 'H05', 'H07', 'H08', 'H09', 'H10'] as CardId[];
function game(): Game {
  let n = 0;
  const result = createGame('hotseat', () => n++ % 2 ? 0 : 0.9, undefined, ['C01']);
  result.active = 0; result.phase = 'deploy'; result.units = []; result.log = [];
  for (const player of result.players) { player.hand = []; player.deck = []; player.grave = []; player.turns = 2; player.matter = player.focus = 10; }
  return result;
}
function choose(g: Game, predicate: (action: Action) => boolean): Action {
  const action = legalActions(g).find(predicate);
  assert.ok(action, `missing action: ${JSON.stringify(legalActions(g))}`);
  return action;
}

test('all catalog creatures retain unique recipes, printed stats and deployment access', () => {
  for (const id of ids) {
    const [card, second] = makeDeck(0, [id, id]);
    assert.deepEqual([card.uid, second.uid], [`0-${id}-0`, `0-${id}-1`]);
    let g = createGame('hotseat', (() => { let n = 0; return () => n++ % 2 ? 0 : 0.9; })(), undefined, [id]);
    assert.equal([...g.players[0].hand, ...g.players[0].deck][0].id, id);
    g = game(); g.players[0].hand = [card];
    g = applyAction(g, choose(g, a => a.type === 'play' && a.card === card.uid && a.cell === 6));
    assert.equal(g.units[0].card.id, id);
    assert.equal(remainingRes(g.units[0]), CARD_BY_ID[id].res);
    assert.match(g.log.at(-1)!.text, new RegExp(CARD_BY_ID[id].name));
    g.phase = 'move'; g.players[0].turns++;
    const moves = legalActions(g).filter(a => a.type === 'move' && a.unit === card.uid);
    assert.ok(moves.some(a => a.cell === 7));
    assert.equal(moves.some(a => a.cell === 17), CARD_BY_ID[id].mov === 'astral');
    g.phase = 'combat'; g.units.push(makeUnit({ id: 'C01', uid: 'target' }, 1, 12, 0));
    const attack = choose(g, a => a.type === 'attack' && a.unit === card.uid && a.target === 'target');
    assert.equal(attack.attackType, CARD_BY_ID[id].attack);
    g = applyAction(g, attack, () => 0);
    const target = g.units.find(u => u.card.uid === 'target');
    assert.equal(target?.damage ?? 5, Math.min(5, CARD_BY_ID[id].atk!));
    assert.ok(g.log.some(entry => entry.text === `${CARD_BY_ID[id].atk} de daño a Guardián de Materia.`));
  }
});

test('catalog hybrid destruction offers reincarnation and retains the unique identity', () => {
  for (const id of ids.filter(id => id.startsWith('H'))) {
    let g = game(); g.phase = 'combat';
    g.units = [makeUnit({ id: 'C02', uid: 'attacker' }, 0, 6, 0), makeUnit({ id, uid: 'hybrid' }, 1, 12, 0)];
    g.units[1].damage = CARD_BY_ID[id].res! - 1;
    g.players[1].deck = [{ id: 'C01', uid: 'bottom' }];
    g = applyAction(g, choose(g, a => a.type === 'attack' && a.target === 'hybrid'), () => 0);
    assert.equal(g.pending?.kind, 'reincarnate');
    assert.equal(g.units.some(u => u.card.uid === 'hybrid'), false);
    g = applyAction(g, choose(g, a => a.type === 'reincarnate' && a.choice === 'yes'), () => 0);
    assert.deepEqual(g.players[1].deck.map(c => c.uid), ['hybrid', 'bottom']);
    assert.deepEqual([g.players[1].matter, g.players[1].focus], [9, 9]);
    assert.ok(g.log.some(entry => entry.text === `${CARD_BY_ID[id].name} reencarna en las últimas posiciones del mazo.`));
  }
});
