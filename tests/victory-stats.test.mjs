import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { test } from 'node:test';

test('victory groups the match and distinct player statistics while preserving controls', async () => {
  const app = { innerHTML: '', querySelector: () => null, addEventListener() {} };
  globalThis.document = { querySelector: selector => selector === '#app' ? app : null, addEventListener() {} };
  const hooks = registerHooks({
    load(url, context, next) {
      if (url.endsWith('/src/style.css')) return { format: 'module', source: '', shortCircuit: true };
      if (!url.endsWith('/src/main.ts')) return next(url, context);
      const source = readFileSync(new URL(url), 'utf8') + `
export const victoryForTest = () => {
  game = { mode: 'hotseat', phase: 'finished', active: 0, winner: 1, turn: 17, players: [
    { name: 'Sur <Azul>', health: 0, sanity: 8, turns: 9, hand: [] },
    { name: 'Norte & Rojo', health: 13, sanity: 4, turns: 8, hand: [] }
  ], log: [] };
  stats = { first: 0, summoned: [2, 7], destroyed: [1, 0], actionsObserved: false };
  commandPanel();
  return foreground;
};`;
      return { format: 'module', source: stripTypeScriptTypes(source), shortCircuit: true };
    },
  });
  try {
    const { victoryForTest } = await import('../src/main.ts');
    const html = victoryForTest();
    assert.match(html, /<h2>Norte &amp; Rojo gana<\/h2>/);
    const cards = [...html.matchAll(/<section class="victory-stat-card">([\s\S]*?)<\/section>/g)].map(match => match[1]);
    assert.equal(cards.length, 3);
    const pairs = card => [...card.matchAll(/<dt>([^<]+)<\/dt>\s*<dd>([^<]+)<\/dd>/g)].map(([, label, value]) => [label, value]);
    assert.deepEqual(pairs(cards[0]), [['Turnos', '17'], ['Comenzó', 'Sur &lt;Azul&gt;']]);
    assert.match(cards[1], /<h3>Sur &lt;Azul&gt;<\/h3>/);
    assert.deepEqual(pairs(cards[1]), [['Vida', '0'], ['Cordura', '8'], ['Invocadas', '2'], ['Criaturas propias destruidas', '1']]);
    assert.match(cards[2], /<h3>Norte &amp; Rojo<\/h3>/);
    assert.deepEqual(pairs(cards[2]), [['Vida', '13'], ['Cordura', '4'], ['Invocadas', '7'], ['Criaturas propias destruidas', '0']]);
    assert.match(html, /<button class="btn btn-primary" data-restart>Nueva partida<\/button><button class="btn btn-ghost mt-2" data-exit>Salir<\/button>/);
  } finally {
    hooks.deregister();
    delete globalThis.document;
  }
});
