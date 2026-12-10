import { planBatch } from './simulation.ts';
import type { MatchJob, MatchRecord } from './simulation.ts';
import type { MatchWorkerCommand, MatchWorkerReply } from './lab-match.worker.ts';
import type { MatchSnapshot } from './statistics.ts';
import { canResumeLab, exclusiveLab, labRevision, readLab, supportsLabRevision, withLabDatabase, writeLab } from './lab-storage.ts';
import type { LabBatch, LabCommand, LabMessage, SavedLab } from './lab-storage.ts';

let cancelled = false;
let paused = false;
let durable = false;
let running = false;
let currentWorker: Worker | undefined;
let abortMatches: (() => void) | undefined;
const send = (message: LabMessage) => self.postMessage(message);

function runMatch(worker: Worker, job: MatchJob, revision: number, signal: AbortSignal, onProgress: (snapshot: MatchSnapshot) => void) {
  return new Promise<MatchRecord | Error>(resolve => {
    const finish = (result: MatchRecord | Error) => { signal.removeEventListener('abort', abort); resolve(result); };
    const abort = () => finish(new Error('Pausada'));
    signal.addEventListener('abort', abort, { once: true });
    worker.onmessage = ({ data }: MessageEvent<MatchWorkerReply>) => {
      if (signal.aborted) return;
      if (data.type === 'result') finish(data.record);
      else if (data.type === 'error') finish(new Error(data.error));
      else onProgress(data.snapshot);
    };
    worker.onerror = event => { event.preventDefault(); finish(new Error(event.message || 'No se pudo ejecutar una partida.')); };
    worker.onmessageerror = () => finish(new Error('No se pudo leer el resultado de una partida.'));
    try { worker.postMessage({ type: 'match', job, revision } satisfies MatchWorkerCommand); }
    catch (error) { finish(error instanceof Error ? error : new Error('No se pudo iniciar una partida.')); }
  });
}

async function run(command: LabCommand) {
  try {
    const limit = Math.max(1, navigator.hardwareConcurrency || 1);
    const requested = command.workers ?? Math.max(1, Math.floor(limit / 2));
    if (!Number.isSafeInteger(requested) || requested < 1 || requested > limit) throw new Error(`Elige entre 1 y ${limit} procesos simultáneos.`);
    const fresh = command.type === 'start' && command.expected === undefined;
    const execute = async (db?: IDBDatabase, stored?: SavedLab) => {
      if (stored?.batch.id !== command.expected) throw new Error('La tanda guardada cambió en otra pestaña.');
      if (stored && !supportsLabRevision(stored.batch.revision)) throw new Error('El motor cambió. Limpia los resultados guardados para iniciar otra tanda.');
      if (command.type === 'start' && stored) throw new Error('Ya hay una tanda guardada. Limpia los resultados para iniciar otra.');
      const config = command.type === 'start' ? command.config : stored!.batch.config;
      const revision = command.type === 'resume' ? stored!.batch.revision : labRevision;
      const jobs = planBatch(config, true);
      let saved: SavedLab;
      if (command.type === 'start') {
        saved = { batch: { id: crypto.randomUUID(), config, total: jobs.length, revision: labRevision, state: 'pending', timing: { elapsedMs: 0, firstIndex: 0 } }, records: [] };
        if (db) await writeLab(db, { replace: true, batch: saved.batch });
      } else {
        saved = stored!;
        if (!canResumeLab(saved, jobs)) {
          throw new Error('Esta tanda guardada no se puede continuar.');
        }
      }
      let next = saved.records.length;
      const timing = saved.batch.timing ?? { elapsedMs: 0, firstIndex: next };
      saved.batch = { ...saved.batch, timing };
      const startedAt = performance.now();
      const checkpoint = (state: LabBatch['state']) => ({ ...saved.batch, state, timing: { ...timing, elapsedMs: timing.elapsedMs + performance.now() - startedAt } });
      const count = Math.min(requested, jobs.length - next);
      const workers: Worker[] = [];
      const pending: Promise<MatchRecord | Error>[] = [];
      const controller = new AbortController();
      const start = (worker: Worker, index: number) => runMatch(worker, jobs[index], revision, controller.signal, snapshot => { if (index === next) send({ type: 'progress', snapshot }); });
      try {
        durable = !!db;
        abortMatches = () => { for (const worker of workers) worker.terminate(); controller.abort(); };
        send({ type: 'ready', saved, workers: count, memoryOnly: !db });
        for (let slot = 0; slot < count && !cancelled && !paused; slot++) {
          const worker = new Worker(new URL('./lab-match.worker.ts', import.meta.url), { type: 'module' });
          workers.push(worker);
          pending.push(start(worker, next + slot));
        }
        // Bound uncommitted results to one per worker.
        for (let slot = 0; next < jobs.length && !cancelled && !paused; next++, slot = (slot + 1) % count) {
          const worker = workers[slot];
          currentWorker = worker;
          send({ type: 'started', job: jobs[next] });
          const record = await pending[slot];
          currentWorker = undefined;
          if (paused || (record instanceof Error && cancelled)) break;
          if (record instanceof Error) throw record;
          const state = record.status === 'cancelled' ? 'cancelled' : next === jobs.length - 1 ? 'finished' : 'pending';
          const batch = checkpoint(state);
          if (db) await writeLab(db, { record, batch });
          saved.batch = batch;
          send({ type: 'result', record });
          if (state !== 'pending') return batch;
          if (!cancelled && !paused && next + count < jobs.length) pending[slot] = start(worker, next + count);
        }
      } finally {
        currentWorker = undefined;
        abortMatches = undefined;
        durable = false;
        for (const worker of workers) worker.terminate();
      }
      if (paused) return saved.batch;
      const batch = checkpoint('cancelled');
      if (db) await writeLab(db, { batch });
      return batch;
    };
    const open = async (locked: boolean) => {
      let entered = false;
      try {
        return await withLabDatabase(async db => {
          entered = true;
          let stored: SavedLab | undefined;
          try { stored = await readLab(db); }
          catch (error) { if (!fresh) throw error; return execute(); }
          if (!locked) {
            if (command.type !== 'start') throw new Error('Este navegador no admite el guardado seguro entre pestañas.');
            return execute(undefined, stored);
          }
          return execute(db, stored);
        });
      } catch (error) {
        if (!entered && fresh) return execute();
        throw error;
      }
    };
    const final = navigator.locks ? await exclusiveLab(() => open(true)) : await open(false);
    send({ type: 'done', state: final.state, timing: final.timing! });
  } catch (error) {
    send({ type: 'error', error: error instanceof Error ? error.message : 'No se pudo ejecutar la simulación.' });
  }
}

self.onmessage = (event: MessageEvent<LabCommand | { type: 'cancel' } | { type: 'pause' }>) => {
  if (event.data.type === 'pause') {
    if (durable && !cancelled && !paused) { paused = true; abortMatches?.(); }
    return;
  }
  if (event.data.type === 'cancel') {
    if (paused) return;
    cancelled = true;
    currentWorker?.postMessage({ type: 'cancel' } satisfies MatchWorkerCommand);
    return;
  }
  if (!running) { running = true; void run(event.data); }
};
