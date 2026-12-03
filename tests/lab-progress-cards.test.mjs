import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const html = readFileSync(new URL('../lab.html', import.meta.url), 'utf8');

test('el progreso presenta 14 datos agrupados y una barra etiquetada', () => {
  const section = html.match(/<section aria-labelledby="progress-title">([\s\S]*?)<\/section>/)?.[1];
  assert.ok(section);
  assert.match(section, /<label[^>]*for="progress"/);
  assert.match(section, /id="progress-percent"/);
  for (const heading of ['Conteos', 'Tiempo y ritmo', 'Datos de la tanda']) assert.match(section, new RegExp(`>${heading}</h3>`));
  for (const label of ['Procesadas', 'Completadas', 'Fallidas', 'Configuradas', 'Limitadas', 'Canceladas', 'Tiempo transcurrido', 'Tiempo restante estimado', 'Partidas por minuto', 'Turnos por minuto', 'Semilla', 'Enfrentamientos', 'Intentos por configuración', 'Partidas simultáneas']) assert.ok(section.includes(`>${label}</`), label);
  assert.equal((section.match(/class="stat progress-card"/g) ?? []).length, 14);
  assert.ok(section.indexOf('id="progress-percent"') < section.indexOf('>Conteos</h3>'));
  assert.ok(section.indexOf('id="status"') > section.indexOf('>Datos de la tanda</h3>'));
});
