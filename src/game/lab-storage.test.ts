import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { labRevision, supportsLabRevision } from './lab-storage.ts';

test('only the current engine revision can be resumed', () => {
  assert.equal(supportsLabRevision(labRevision), true);
  for (const revision of [1, 2, 3, 4, labRevision + 1]) assert.equal(supportsLabRevision(revision), false);
});
