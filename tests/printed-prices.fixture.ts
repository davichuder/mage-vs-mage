import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';

const fixture = import.meta.url;
const inHistoricalChild = process.execArgv.includes('--import') && process.execArgv.includes(fixture);

if (inHistoricalChild) {
  const balance = new URL('../src/game/balance-costs.ts', import.meta.url).href;
  registerHooks({
    load(url, context, nextLoad) {
      if (url === balance) return { format: 'module', source: 'export const BALANCE_COSTS = {};', shortCircuit: true };
      return nextLoad(url, context);
    },
  });
  const { BALANCE_COSTS } = await import('../src/game/balance-costs.ts');
  const { PLAYABLE_CARD_BY_ID } = await import('../src/game/cards.ts');
  assert.deepEqual(BALANCE_COSTS, {});
  assert.deepEqual([PLAYABLE_CARD_BY_ID.C01.matter, PLAYABLE_CARD_BY_ID.M08.focus], [2, 1]);
}

// Return true only in the isolated replay; a failing child must fail its parent.
export function historicalReplay(testFile: string, name: string): boolean {
  if (inHistoricalChild) return true;
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const pattern = `^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`;
  const child = spawnSync(process.execPath, [
    '--import', fixture, '--test', '--test-reporter=tap', '--test-name-pattern', pattern, fileURLToPath(testFile),
  ], { encoding: 'utf8', env });
  assert.equal(child.status, 0, `Historical replay failed: ${child.error ?? ''}\n${child.stdout}\n${child.stderr}`);
  const lines = child.stdout.split(/\r?\n/);
  assert.equal(lines.filter(line => line === `# Subtest: ${name}`).length, 1,
    `Historical replay did not execute the named test:\n${child.stdout}\n${child.stderr}`);
  assert.equal(lines.filter(line => line === `ok 1 - ${name}`).length, 1,
    `Historical replay did not pass the named test:\n${child.stdout}\n${child.stderr}`);
  assert.ok(lines.includes('# tests 1') && lines.includes('# pass 1'),
    `Historical replay did not pass exactly one test:\n${child.stdout}\n${child.stderr}`);
  return false;
}
