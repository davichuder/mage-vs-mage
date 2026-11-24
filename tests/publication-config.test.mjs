import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n');

test('CI has read-only permissions and runs every local gate', () => {
  const ci = read('.github/workflows/ci.yml');
  for (const text of [
    'push:\n    branches: [main]',
    'pull_request:\n    branches: [main]',
    'permissions:\n  contents: read',
    'persist-credentials: false',
    'actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803',
    'actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38',
    "node-version: '24'",
    'npm ci --ignore-scripts',
    'npm run check',
    'npm test',
    'node --test tests/independent-very-hard.test.mjs',
    'node --test tests/publication-config.test.mjs',
    'npm run build',
  ]) assert.ok(ci.includes(text), text);
  assert.doesNotMatch(ci, /pull_request_target|secrets\.|\$\{\{|write-all|contents:\s*write|id-token:/);
});

test('Netlify configuration and guide separate build settings from account connection', () => {
  assert.equal(read('netlify.toml').trim(),
    '[build]\n  command = "npm run build"\n  publish = "dist"' +
    '\n\n[build.environment]\n  NODE_VERSION = "24"');
  const doc = read('docs/NETLIFY.md');
  for (const text of [
    'do not connect an',
    'production branch to `main`',
    'Deploy Previews',
    'Require **Verify game**',
    'automatic publishing is on',
    'does not\nadd online matches',
  ]) assert.ok(doc.includes(text), text);
});
