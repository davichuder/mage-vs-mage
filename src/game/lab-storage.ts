import type { BatchMessage } from './batch-session.ts';
import type { BatchConfig, MatchJob, MatchRecord } from './simulation.ts';

const dbName = 'mage-vs-mage-lab';
const store = 'latest';
const metadataKey = 'batch';
// Bump whenever simulation rules, roster, planning or bot policies change.
export const labRevision = 10;
export const supportsLabRevision = (revision: number) => revision === labRevision;

export interface LabTiming { elapsedMs: number; firstIndex: number }
export interface LabBatch {
  id: string;
  config: BatchConfig;
  total: number;
  revision: number;
  state: 'pending' | 'finished' | 'cancelled';
  timing?: LabTiming;
}
export interface SavedLab { batch: LabBatch; records: MatchRecord[] }
export function canResumeLab({ batch, records }: SavedLab, jobs: MatchJob[]): boolean {
  return batch.state === 'pending' && batch.total === jobs.length && records.length < jobs.length &&
    !records.some((record, index) => record.index !== index || record.seed !== jobs[index].seed || record.bots.some((bot, seat) => bot !== jobs[index].bots[seat]) || record.status === 'cancelled');
}
export type LabCommand = ({ type: 'start'; config: BatchConfig; expected?: string } | { type: 'resume'; expected: string }) & { workers?: number };
export type LabMessage = Exclude<BatchMessage, { type: 'done' }> | { type: 'ready'; saved: SavedLab; workers: number; memoryOnly: boolean } | { type: 'done'; state: LabBatch['state']; timing: LabTiming };

export async function withLabDatabase<T>(use: (db: IDBDatabase) => Promise<T>): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(dbName, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(store);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error('No se pudo abrir el almacenamiento del laboratorio.'));
  });
  try { return await use(db); } finally { db.close(); }
}

export async function exclusiveLab<T>(run: () => Promise<T>): Promise<T> {
  if (!navigator.locks) throw new Error('Este navegador no admite el guardado seguro entre pestañas.');
  return navigator.locks.request(dbName, { ifAvailable: true }, lock => {
    if (!lock) throw new Error('Otra pestaña está usando el laboratorio.');
    return run();
  });
}

export function readLab(db: IDBDatabase): Promise<SavedLab | undefined> {
  const table = db.transaction(store).objectStore(store);
  const meta = table.get(metadataKey);
  const records = table.getAll(IDBKeyRange.upperBound(metadataKey, true));
  return new Promise((resolve, reject) => {
    table.transaction.oncomplete = () => resolve(meta.result && { batch: meta.result, records: records.result });
    table.transaction.onabort = () => reject(new Error('No se pudieron leer los resultados guardados.'));
  });
}

export function writeLab(db: IDBDatabase, changes: { replace?: boolean; batch?: LabBatch; record?: MatchRecord }): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(new Error('No se pudo guardar el avance. Se conserva el último avance guardado.'));
    const table = tx.objectStore(store);
    if (changes.replace) table.clear();
    if (changes.batch) table.put(changes.batch, metadataKey);
    if (changes.record) table.add(changes.record, changes.record.index);
  });
}
