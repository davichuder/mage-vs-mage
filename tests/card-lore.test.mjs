import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { test } from 'node:test';

test('card reference preserves rules and presents origin and closed lore', async () => {
  const app = { innerHTML: '', querySelector: () => null, addEventListener() {} };
  globalThis.document = { querySelector: s => s === '#app' ? app : null, addEventListener() {} };
  const hooks = registerHooks({
    load(url, context, next) {
      if (url.endsWith('/src/style.css')) return { format: 'module', source: '', shortCircuit: true };
      if (!url.endsWith('/src/main.ts')) return next(url, context);
      const source = readFileSync(new URL(url), 'utf8') + '\nexport const referenceForTest = () => cardReference(CARDS.C01);';
      return { format: 'module', source: stripTypeScriptTypes(source), shortCircuit: true };
    },
  });
  try {
    const { referenceForTest } = await import('../src/main.ts');
    const html = referenceForTest();
    assert.match(html, /Guardián de Materia/);
    assert.match(html, /Movimiento terrestre/);
    assert.match(html, /Con 3–5, elige un efecto válido/);
    assert.match(html, /<p><b>Origen:<\/b> Universo de Mage vs\. Mage<\/p>/);
    assert.match(html, /<details class="card-effects"><summary>Lore<\/summary><p>Los guardianes de Materia prestan juramento[^<]+<\/p><\/details>/);
  } finally {
    hooks.deregister();
    delete globalThis.document;
  }
});
