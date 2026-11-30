import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { test } from 'node:test';

test('card reference preserves rules and presents origin and closed lore', async () => {
  const app = { innerHTML: '', querySelector: () => null, addEventListener() {} };
  let sheet;
  globalThis.document = { querySelector: s => s === '#app' ? app : null, addEventListener() {}, createElement: () => (sheet = { setAttribute() {}, addEventListener() {}, showModal() {} }), body: { append() {} } };
  const hooks = registerHooks({
    load(url, context, next) {
      if (url.endsWith('/src/style.css')) return { format: 'module', source: '', shortCircuit: true };
      if (!url.endsWith('/src/main.ts')) return next(url, context);
      const source = readFileSync(new URL(url), 'utf8') + '\nexport const referenceForTest = () => cardReference(CARDS.C01); export const deckForTest = showDeck;';
      return { format: 'module', source: stripTypeScriptTypes(source), shortCircuit: true };
    },
  });
  try {
    const { referenceForTest, deckForTest } = await import('../src/main.ts');
    const html = referenceForTest();
    assert.match(html, /Guardián de Materia/);
    assert.match(html, /Movimiento terrestre/);
    assert.match(html, /Con 3–5, elige un efecto válido/);
    assert.match(html, /<p><b>Origen:<\/b> Universo de Mage vs\. Mage<\/p>/);
    assert.match(html, /<details class="card-effects"><summary>Lore<\/summary><p>Los guardianes de Materia prestan juramento[^<]+<\/p><\/details>/);
    deckForTest();
    assert.match(sheet.innerHTML, /Kappa/);
    assert.match(sheet.innerHTML, /Botas de Marcha/);
    assert.match(sheet.innerHTML, /data-piece="N01"/);
    assert.match(sheet.innerHTML, /Balanza Vital/);
    assert.match(sheet.innerHTML, /Mazo actual[\s\S]+3 copias por mazo[\s\S]+Inventario de cartas/);
    const kappa = sheet.innerHTML.match(/<article class="reference-card body">(?:(?!<\/article>)[\s\S])*<h3>Kappa<\/h3>[\s\S]*?<\/article>/)?.[0];
    assert.ok(kappa);
    assert.match(kappa, /Origen:<\/b> Folclore japonés/);
    assert.match(kappa, /<summary>Lore<\/summary>/);
    assert.doesNotMatch(kappa, /Con 3–5, elige un efecto válido/);
  } finally {
    hooks.deregister();
    delete globalThis.document;
  }
});
