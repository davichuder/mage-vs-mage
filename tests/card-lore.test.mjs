import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { test } from 'node:test';

test('card reference preserves rules and presents origin and closed lore', async () => {
  const app = { innerHTML: '', querySelector: () => null, listeners: {}, addEventListener(type, callback) { this.listeners[type] = callback; } };
  let sheet;
  globalThis.document = {
    querySelector: s => s === '#app' ? app : s === '#reference-dialog' ? sheet : null,
    addEventListener() {},
    createElement: () => (sheet = {
      setAttribute() {}, showModal() {}, remove() {},
      addEventListener(type, callback) { this.listeners[type] = callback; },
      listeners: {},
      set innerHTML(html) {
        this.html = html;
        this.buttons = [...html.matchAll(/<button[^>]*data-(family|kind)-filter="([^"]+)"[^>]*aria-pressed="true"/g)].map(([, type, value]) => ({
          dataset: { [type === 'family' ? 'familyFilter' : 'kindFilter']: value }, pressed: 'true',
          getAttribute() { return this.pressed; }, setAttribute(_name, pressed) { this.pressed = pressed; },
          closest() { return this; },
        }));
        this.articles = [...html.matchAll(/<article class="reference-card ([^"]+)" data-family="([^"]+)" data-kind="([^"]+)">/g)]
          .map(([, , family, kind]) => ({ dataset: { family, kind }, hidden: false }));
        this.count = { textContent: '' };
      },
      get innerHTML() { return this.html; },
      querySelector(selector) { return selector === '[data-catalog-count]' ? this.count : null; },
      querySelectorAll(selector) {
        if (selector === '[data-catalog-list] article') return this.articles;
        const key = selector.startsWith('[data-family-filter]') ? 'familyFilter' : 'kindFilter';
        return this.buttons.filter(button => button.dataset[key] && button.pressed === 'true');
      },
    }),
    body: { append() {} },
  };
  const hooks = registerHooks({
    load(url, context, next) {
      if (url.endsWith('/src/style.css')) return { format: 'module', source: '', shortCircuit: true };
      if (!url.endsWith('/src/main.ts')) return next(url, context);
      const source = readFileSync(new URL(url), 'utf8') + '\nexport const referenceForTest = (id = "C01") => cardReference(CARD_BY_ID[id]); export const unitForTest = (unit, active = 0, turns = 2, phase = "combat") => { game = { mode: "hotseat", active, phase, players: [{ name: "Sur", turns, hand: [] }, { name: "Norte", turns, hand: [] }], units: [unit], log: [] }; selectedUnit = unit.card.uid; return commandPanel(); }; export const deckForTest = showDeck; export const headerForTest = header; export const matchForTest = () => { game = { players: [{ hand: [{ id: "H01" }], deck: [{ id: "H01" }], grave: [], exile: [] }, {}] }; initialDeck = ["C01", "C01", "M02"]; };';
      return { format: 'module', source: stripTypeScriptTypes(source), shortCircuit: true };
    },
  });
  try {
    const { referenceForTest, unitForTest, deckForTest, headerForTest, matchForTest } = await import('../src/main.ts');
    const html = referenceForTest();
    assert.match(html, /Guardián de Materia/);
    assert.match(html, /Movimiento terrestre/);
    assert.match(html, /Con 3–5, elige un efecto válido/);
    assert.match(html, /<p><b>Origen:<\/b> Universo de Mage vs\. Mage<\/p>/);
    assert.match(html, /<details class="card-effects"><summary>Lore<\/summary><p>Los guardianes de Materia prestan juramento[^<]+<\/p><\/details>/);
    const printed = referenceForTest('N01');
    assert.match(printed, /Con 4–5[^<]*Anclaje/);
    assert.match(printed, /6[^<]*crítico/);
    assert.doesNotMatch(printed, /elige un efecto válido/);
    const unit = { card: { id: 'C01', uid: 'u' }, owner: 0, cell: 6, bornOn: 0, damage: 0, resPenalty: 0, moved: false, attacked: false, equipment: { id: 'E02', uid: 'e' }, extraEquipment: [{ id: 'E18', uid: 'm' }], stunUntil: 3, bleedOn: 3 };
    const selected = unitForTest(unit);
    assert.match(selected, /ATK normal[^<]*físico: 2[^<]*mental: 1/);
    assert.match(selected, /antes de[^<]*defensas/i);
    assert.match(selected, /Vértigo activo[^<]*próximo turno propio/);
    assert.match(selected, /Hemorragia activa[^<]*próximo turno propio/);
    assert.match(unitForTest(unit, 0, 3), /Vértigo activo[^<]*este turno/);
    assert.match(unitForTest({ ...unit, moved: true, equipment: { id: 'E31', uid: 'e' }, extraEquipment: [] }), /ATK normal[^<]*físico: 2[^<]*mental: 1/);
    assert.match(unitForTest({ ...unit, equipment: { id: 'H02', uid: 'e' }, extraEquipment: [] }), /ataque físico[^<]*físico: 1[^<]*mental: 0[\s\S]*ataque mental[^<]*físico: 0[^<]*mental: 1/i);
    assert.match(unitForTest({ ...unit, mirrorAttack: true }), /sin objetivo[^<]*depende del objetivo/i);
    assert.match(unitForTest({ ...unit, printed: { guard: 3, anchor: 3, 'purifying-flame': 0 } }), /Anclaje[^<]*próximo turno propio[\s\S]*Guardia[^<]*inicio del próximo turno propio/);
    assert.doesNotMatch(unitForTest({ ...unit, printed: { 'purifying-flame': 0 } }), /Llama purificadora activa/);
    deckForTest();
    const assertFilterGroups = () => {
      assert.match(sheet.innerHTML, /<fieldset[^>]*>\s*<legend>Tipo de carta<\/legend>[\s\S]*?data-kind-filter=[\s\S]*?<\/fieldset>\s*<fieldset[^>]*>\s*<legend>Categoría<\/legend>[\s\S]*?data-family-filter=[\s\S]*?<\/fieldset>/);
    };
    assertFilterGroups();
    assert.match(sheet.innerHTML, /Kappa/);
    assert.match(sheet.innerHTML, /Botas de Marcha/);
    assert.match(sheet.innerHTML, /data-piece="N01"/);
    assert.match(sheet.innerHTML, /Balanza Vital/);
    assert.match(sheet.innerHTML, /Mazo inicial[\s\S]+60 cartas[\s\S]+Inventario de cartas/);
    assert.equal(sheet.count.textContent, '198 diseños');
    const body = sheet.buttons.find(button => button.dataset.familyFilter === 'body');
    sheet.listeners.click({ target: body });
    assert.equal(body.pressed, 'false');
    assert.ok(sheet.articles.some(article => article.dataset.family === 'body'));
    assert.ok(sheet.articles.every(article => article.hidden === (article.dataset.family === 'body')));
    assert.equal(sheet.count.textContent, `${sheet.articles.filter(article => !article.hidden).length} diseños`);
    const kappa = sheet.innerHTML.match(/<article class="reference-card body"[^>]*>(?:(?!<\/article>)[\s\S])*<h3>Kappa<\/h3>[\s\S]*?<\/article>/)?.[0];
    assert.ok(kappa);
    assert.match(kappa, /Origen:<\/b> Folclore japonés/);
    assert.match(kappa, /<summary>Lore<\/summary>/);
    assert.doesNotMatch(kappa, /Con 3–5, elige un efecto válido/);

    assert.match(headerForTest(), /data-deck[^>]*>Mazo<\/button>/);
    assert.doesNotMatch(headerForTest(), /data-my-deck/);
    assert.match(headerForTest(true), /data-deck[^>]*>Mazo<\/button>/);
    assert.match(headerForTest(true), /class="btn btn-ghost btn-sm" data-my-deck>Mi mazo<\/button>/);
    matchForTest();
    const click = dataset => app.listeners.click({ target: { closest: () => ({ dataset }) }, preventDefault() {} });
    click({ myDeck: '' });
    assert.match(sheet.innerHTML, /Mi mazo/);
    assertFilterGroups();
    assert.ok(sheet.buttons.every(button => button.pressed === 'true'));
    assert.equal(sheet.articles.length, 2);
    assert.match(sheet.innerHTML, /Guardián de Materia[\s\S]*?2 copias/);
    assert.match(sheet.innerHTML, /1 copia(?:<|\s)/);
    assert.doesNotMatch(sheet.innerHTML, /data-piece="H01"/);
    const deckBody = sheet.buttons.find(button => button.dataset.familyFilter === 'body');
    sheet.listeners.click({ target: deckBody });
    assert.ok(sheet.articles.every(article => article.hidden === (article.dataset.family === 'body')));
    const deckKind = sheet.buttons.find(button => button.dataset.kindFilter === 'creature');
    sheet.listeners.click({ target: deckKind });
    assert.equal(deckBody.pressed, 'false');
    assert.equal(deckKind.pressed, 'false');
    assert.ok(sheet.articles.every(article => article.hidden === (article.dataset.family === 'body' || article.dataset.kind === 'creature')));
    assert.equal(sheet.count.textContent, `${sheet.articles.filter(article => !article.hidden).length} diseños`);
    click({ deck: '' });
    assert.equal(sheet.articles.length, 198);
    assert.ok(sheet.buttons.every(button => button.pressed === 'true'));
    const kind = sheet.buttons.find(button => button.dataset.kindFilter === 'creature');
    sheet.listeners.click({ target: kind });
    const family = sheet.buttons.find(button => button.dataset.familyFilter === 'body');
    sheet.listeners.click({ target: family });
    assert.equal(kind.pressed, 'false');
    assert.equal(family.pressed, 'false');
    assert.ok(sheet.articles.every(article => article.hidden === (article.dataset.family === 'body' || article.dataset.kind === 'creature')));
    assert.equal(sheet.count.textContent, `${sheet.articles.filter(article => !article.hidden).length} diseños`);
  } finally {
    hooks.deregister();
    delete globalThis.document;
  }
});
