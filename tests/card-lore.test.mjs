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
      setAttribute() {}, showModal() { this.open = true; }, remove() { this.removed = true; },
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
    assert.match(sheet.innerHTML, /<h2 id="reference-title">Colección completa<\/h2>/);
    assert.doesNotMatch(sheet.innerHTML, /<h3>Mazo inicial<\/h3>|Se sortea al comenzar cada duelo\./);
    assert.equal(sheet.articles.length, 198);
    assert.equal((sheet.innerHTML.match(/<p>Vigente<\/p>/g) ?? []).length, 156);
    assert.equal((sheet.innerHTML.match(/<p>Histórica<\/p>/g) ?? []).length, 42);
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

    assert.match(headerForTest(), /class="btn btn-ghost btn-sm" data-deck>Colección completa<\/button>/);
    assert.doesNotMatch(headerForTest(), /data-my-deck/);
    assert.match(headerForTest(true), /class="btn btn-ghost btn-sm" data-deck>Colección completa<\/button>/);
    assert.match(headerForTest(true), /class="btn btn-ghost btn-sm" data-my-deck>Mazo inicial<\/button>/);
    matchForTest();
    const click = dataset => app.listeners.click({ target: { closest: () => ({ dataset }) }, preventDefault() {} });
    click({ myDeck: '' });
    assert.match(sheet.innerHTML, /<h2 id="reference-title">Mazo inicial<\/h2>/);
    assert.match(sheet.innerHTML, /Composición inicial compartida, sin orden ni manos\./);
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
    assert.match(sheet.innerHTML, /<h2 id="reference-title">Colección completa<\/h2>/);
    assert.doesNotMatch(sheet.innerHTML, /<h3>Mazo inicial<\/h3>|\b[123] copias?\b/);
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
    click({ rules: '' });
    assert.equal(sheet.open, true);
    assert.match(sheet.innerHTML, /Reglas del duelo/);
    const effectSvg = id => {
      const found = sheet.innerHTML.match(new RegExp(`<span class="effect-icon" data-effect-icon="${id}" title="[^"]*" aria-label="([^"]+)">(<svg[^>]*>.*?</svg>)`));
      assert.ok(found, `missing rendered icon ${id}`);
      return { label: found[1], svg: found[2] };
    };
    const namedEffects = [
      ['purifying-flame', 'Llama purificadora'], ['guard', 'Guardia'], ['scapegoat', 'Chivo expiatorio'],
      ['knights-promise', 'Promesa de los Caballeros'], ['spotlight', 'Centro de atención'], ['false-promise', 'Falsa promesa'],
    ];
    const heart = '<path d="M12 21 3 12C-3 4 7-1 12 6c5-7 15-2 9 6Z"/>';
    assert.ok(html.includes(heart));
    assert.match(effectSvg('push').svg, /<path d="M3 8h10M3 12h13M3 16h10m1-9 5 5-5 5"\/>/);
    assert.equal(effectSvg('anchor').svg, effectSvg('overstimulate').svg);
    const shapes = namedEffects.map(([id, name]) => {
      const { label, svg } = effectSvg(id);
      assert.ok(label.startsWith(`${name}: `));
      assert.match(svg, /viewBox="0 0 24 24"[^>]*aria-hidden="true"/);
      assert.ok(!svg.includes(heart) && !svg.includes('undefined'));
      return svg;
    });
    assert.equal(new Set(shapes).size, namedEffects.length);
    assert.match(sheet.innerHTML, /20 de Vida y 20 de Cordura/);
    assert.match(sheet.innerHTML, /ATK[^<]*ataque[^<]*RES[^<]*Resistencia/i);
    assert.match(sheet.innerHTML, /Vanguardia[^<]*centro[^<]*Retaguardia[^<]*detrás/i);
    assert.match(sheet.innerHTML, /adyacente[^<]*no en diagonal/i);
    assert.match(sheet.innerHTML, /Materia y Foco[^<]*recursos[^<]*pagar[^<]*cartas/i);
    assert.match(sheet.innerHTML, /1 de Vida o Cordura[^<]*2 de daño aplicado a esa misma barra/i);
    assert.match(sheet.innerHTML, /0 de RES[^<]*destruida[^<]*no necesita[^<]*negativ/i);
    assert.match(sheet.innerHTML, /movimiento normal que empieza en (?:una )?Vanguardia[^<]*adyacente[^<]*casilla inicial/i);
    assert.match(sheet.innerHTML, /por ejemplo[^<]*mueve[^<]*al lado[^<]*misma Vanguardia[^<]*enemig[oa][^<]*adyacente[^<]*casilla inicial[^<]*oportunidad/i);
    assert.match(sheet.innerHTML, /1 de Vida o Cordura[\s\S]*2 de daño aplicado[\s\S]*0[\s\S]*duelo termina[\s\S]*curación posterior de 2[^<]*no lo revive/i);
    assert.match(sheet.innerHTML, /1 de RES[\s\S]*2 de daño aplicado[\s\S]*destruida[\s\S]*curación posterior de 2[^<]*no la revive/i);
    assert.match(sheet.innerHTML, /Antes de la primera etapa[\s\S]*protecciones[\s\S]*Llama purificadora[\s\S]*Delirio[\s\S]*Roba una carta[\s\S]*primera etapa es Recarga/i);
    assert.match(sheet.innerHTML, /primer jugador[^<]*sexta carta[^<]*antes de Recarga/i);
    assert.match(sheet.innerHTML, /Oportunidad es una reacción[^<]*antes de[^<]*movimiento normal[^<]*Vanguardia[^<]*adyacente/i);
    assert.match(sheet.innerHTML, /defensor elige[^<]*una sola[^<]*automáticamente[^<]*1–2[^<]*falla[^<]*3–6[^<]*1 de daño[^<]*ataque normal/i);
    assert.match(sheet.innerHTML, /destruida[^<]*no completa el movimiento[^<]*Astral[^<]*diagonal[^<]*pasar junto/i);
    assert.match(sheet.innerHTML, /Llama purificadora[\s\S]*Delirio[\s\S]*robar/);
    assert.match(sheet.innerHTML, /evasión[\s\S]*defensas[\s\S]*reacciones[\s\S]*efecto/i);
    assert.match(sheet.innerHTML, /descartar hasta tener como máximo 7[\s\S]*Fin de turno[\s\S]*condenadas[\s\S]*Corazón de Tarasca[\s\S]*Falsa promesa[\s\S]*victoria[\s\S]*rival/i);
    assert.match(sheet.innerHTML, /Orden de un ataque[\s\S]*victoria[\s\S]*efecto válido[\s\S]*recuperaciones pendientes[\s\S]*Reencarnación[\s\S]*cadena/i);
    assert.match(sheet.innerHTML, /mazo vacío[^<]*1 de Cordura/i);
    assert.match(sheet.innerHTML, /Recarga[\s\S]*Desguazar[\s\S]*Despliegue[\s\S]*Maniobra[\s\S]*Combate[\s\S]*Limpieza/);
    assert.doesNotMatch(sheet.innerHTML, /<a\b|\bdownload\b|reglamento (?:actual|histórico) v0[45]/i);
    assert.match(sheet.innerHTML, /aria-label="Cerrar"/);
    sheet.listeners.close();
    assert.equal(sheet.removed, true);
  } finally {
    hooks.deregister();
    delete globalThis.document;
  }
});
