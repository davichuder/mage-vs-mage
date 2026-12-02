import type { MatchJob, MatchRecord } from './simulation.ts';
import type { MatchSnapshot } from './statistics.ts';

export type BatchMessage = { type: 'started'; job: MatchJob } | { type: 'progress'; snapshot: MatchSnapshot } | { type: 'result'; record: MatchRecord } | { type: 'done' } | { type: 'error'; error: string };
export interface Session { generation: number; total: number; running: boolean; cancelling?: boolean; records: MatchRecord[]; current?: MatchJob; snapshot?: MatchSnapshot; problem?: string }
export const beginSession = (generation: number, total: number): Session => ({ generation, total, running: true, records: [] });
export const requestCancel = (state: Session): Session => state.running ? { ...state, cancelling: true } : state;
export function receive(state: Session, generation: number, message: BatchMessage): Session {
  if (!state.running || state.generation !== generation) return state;
  switch (message.type) {
    case 'started': return { ...state, current: message.job, snapshot: undefined };
    case 'progress': return state.current ? { ...state, snapshot: message.snapshot } : state;
    case 'result': return { ...state, records: [...state.records, message.record], current: undefined, snapshot: undefined };
    case 'done': return { ...state, running: false, cancelling: false, current: undefined, snapshot: undefined };
    case 'error': return interrupt(state, message.error);
  }
}
export function interrupt(state: Session, reason: 'cancelled' | string): Session {
  if (!state.running) return state;
  const record: MatchRecord | undefined = state.current && { ...state.current, status: reason === 'cancelled' ? 'cancelled' : 'failed', snapshot: state.snapshot, ...(reason === 'cancelled' ? {} : { error: reason }) };
  return { ...state, running: false, cancelling: false, current: undefined, snapshot: undefined, records: record ? [...state.records, record] : state.records, problem: reason === 'cancelled' ? undefined : reason };
}
