import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { labRevision, supportsLabRevision } from './lab-storage.ts';

test('only the current engine revision can be resumed', () => {
  assert.equal(supportsLabRevision(labRevision), true);
  for (const revision of [1, 2, 3, 4, 5, 6, labRevision + 1]) assert.equal(supportsLabRevision(revision), false);
});

test('fresh worker runs in memory when IndexedDB is unavailable', async () => {
  const messages: any[] = [];
  let finish!: () => void;
  const done = new Promise<void>(resolve => { finish = resolve; });
  const scope: any = { postMessage(message: any) { messages.push(message); if (message.type === 'done' || message.type === 'error') finish(); } };
  Object.defineProperty(globalThis, 'self', { value: scope, configurable: true });
  Object.defineProperty(globalThis, 'navigator', { value: { hardwareConcurrency: 1, locks: { request: (_name: string, _options: unknown, callback: (lock: object) => unknown) => callback({}) } }, configurable: true });
  Object.defineProperty(globalThis, 'indexedDB', { value: undefined, configurable: true });
  Object.defineProperty(globalThis, 'Worker', { configurable: true, value: class {
    onmessage!: (event: unknown) => void;
    postMessage({ job }: any) { queueMicrotask(() => this.onmessage({ data: { type: 'result', record: { ...job, status: 'failed', error: 'fixture' } } })); }
    terminate() {}
  } });
  await import('./simulation.worker.ts');
  scope.onmessage({ data: { type: 'start', config: { gamesPerPair: 30, seed: 42, bots: ['easy', 'easy'] }, workers: 1 } });
  await done;
  assert.equal(messages[0].type, 'ready');
  assert.equal(messages[0].memoryOnly, true);
  assert.equal(messages.filter(message => message.type === 'result').length, 30);
  assert.equal(messages.at(-1).type, 'done');
});

test('busy lock and stale expected checkpoint never fall back', async () => {
  for (const busy of [true, false]) {
    const messages: any[] = [];
    let finish!: () => void;
    const done = new Promise<void>(resolve => { finish = resolve; });
    const scope: any = { postMessage(message: any) { messages.push(message); if (message.type === 'error') finish(); } };
    Object.defineProperty(globalThis, 'self', { value: scope, configurable: true });
    Object.defineProperty(globalThis, 'navigator', { value: { hardwareConcurrency: 1, locks: { request: (_name: string, _options: unknown, callback: (lock: object | null) => unknown) => callback(busy ? null : {}) } }, configurable: true });
    Object.defineProperty(globalThis, 'indexedDB', { value: undefined, configurable: true });
    await import(`./simulation.worker.ts?busy=${busy}`);
    scope.onmessage({ data: { type: 'start', config: { gamesPerPair: 30, seed: 42, bots: ['easy', 'easy'] }, workers: 1, ...(busy ? {} : { expected: 'old' }) } });
    await done;
    assert.equal(messages.length, 1);
    assert.equal(messages[0].type, 'error');
    if (busy) assert.equal(messages[0].error, 'Otra pestaña está usando el laboratorio.');
  }
});

for (const type of ['start', 'resume'] as const) test(`revision 6 ${type} preserves saved batch and records`, async () => {
  const batch = { id: 'old', revision: 6, state: 'pending', config: { gamesPerPair: 30, seed: 42 }, total: 480 };
  const records = [{ index: 0, seed: 42, bots: ['easy', 'easy'], status: 'failed' }];
  const before = structuredClone({ batch, records });
  let writes = 0;
  let finish!: (message: any) => void;
  const done = new Promise<any>(resolve => { finish = resolve; });
  const scope: any = { postMessage(message: any) { if (message.type === 'error' || message.type === 'done') finish(message); } };
  Object.defineProperty(globalThis, 'self', { value: scope, configurable: true });
  Object.defineProperty(globalThis, 'navigator', { value: { hardwareConcurrency: 1, locks: { request: (_name: string, _options: unknown, callback: (lock: object) => unknown) => callback({}) } }, configurable: true });
  Object.defineProperty(globalThis, 'IDBKeyRange', { value: { upperBound: () => 0 }, configurable: true });
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: { open() {
    const request: any = { result: { close() {}, transaction(_name: string, mode?: string) {
      if (mode === 'readwrite') writes++;
      const tx: any = { objectStore() { return { transaction: tx, get: () => ({ result: batch }), getAll() { queueMicrotask(() => tx.oncomplete()); return { result: records }; } }; } };
      return tx;
    } } };
    queueMicrotask(() => request.onsuccess()); return request;
  } } });
  await import(`./simulation.worker.ts?v5=${type}`);
  scope.onmessage({ data: type === 'start' ? { type, expected: 'old', config: batch.config, workers: 1 } : { type, expected: 'old', workers: 1 } });
  assert.deepEqual(await done, { type: 'error', error: 'El motor cambió. Limpia los resultados guardados para iniciar otra tanda.' });
  assert.equal(writes, 0);
  assert.deepEqual({ batch, records }, before);
});

for (const [name, revision, expected, error] of [
  ['compatible', labRevision, 'old', undefined],
  ['incompatible', 4, 'old', 'El motor cambió'],
  ['stale', labRevision, 'replaced', 'La tanda guardada cambió'],
] as const) test(`without locks a ${name} checkpoint is never overwritten`, async () => {
  const messages: any[] = [];
  let finish!: () => void;
  const done = new Promise<void>(resolve => { finish = resolve; });
  const saved = { id: 'old', revision };
  let writes = 0;
  const scope: any = { postMessage(message: any) { messages.push(message); if (message.type === 'error' || message.type === 'done') finish(); } };
  Object.defineProperty(globalThis, 'self', { value: scope, configurable: true });
  Object.defineProperty(globalThis, 'navigator', { value: { hardwareConcurrency: 1 }, configurable: true });
  Object.defineProperty(globalThis, 'IDBKeyRange', { value: { upperBound: () => 0 }, configurable: true });
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: { open() {
    const request: any = { result: { close() {}, transaction(_name: string, mode?: string) {
      if (mode === 'readwrite') writes++;
      const tx: any = { objectStore() { return { transaction: tx, get: () => ({ result: saved }), getAll() { queueMicrotask(() => tx.oncomplete()); return { result: [] }; } }; } };
      return tx;
    } } };
    queueMicrotask(() => request.onsuccess());
    return request;
  } } });
  Object.defineProperty(globalThis, 'Worker', { configurable: true, value: class {
    onmessage!: (event: unknown) => void;
    postMessage({ job }: any) { queueMicrotask(() => this.onmessage({ data: { type: 'result', record: { ...job, status: 'failed' } } })); }
    terminate() {}
  } });
  await import(`./simulation.worker.ts?no-locks=${name}`);
  scope.onmessage({ data: { type: 'start', config: { gamesPerPair: 30, seed: 42, bots: ['easy', 'easy'] }, workers: 1, expected } });
  await done;
  if (error) {
    assert.equal(messages.length, 1);
    assert.equal(messages[0].type, 'error');
    assert.ok(messages[0].error.startsWith(error));
  } else {
    assert.equal(messages[0].type, 'ready');
    assert.equal(messages[0].memoryOnly, true);
    assert.equal(messages[0].saved.records.length, 0);
    assert.equal(messages.filter(message => message.type === 'result').length, 30);
    assert.equal(messages.at(-1).type, 'done');
  }
  assert.equal(writes, 0);
  assert.deepEqual(saved, { id: 'old', revision });
});
