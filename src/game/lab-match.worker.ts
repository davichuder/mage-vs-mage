import { simulateMatch } from './simulation.ts';
import type { MatchJob, MatchRecord } from './simulation.ts';
import type { MatchSnapshot } from './statistics.ts';

export type MatchWorkerCommand = { type: 'match'; job: MatchJob; revision: number } | { type: 'cancel' };
export type MatchWorkerReply = { type: 'progress'; snapshot: MatchSnapshot } | { type: 'result'; record: MatchRecord } | { type: 'error'; error: string };

let active: { cancelled: boolean } | undefined;
self.onmessage = async ({ data }: MessageEvent<MatchWorkerCommand>) => {
  if (data.type === 'cancel') {
    if (active) active.cancelled = true;
    return;
  }
  const match = active = { cancelled: false };
  const send = (message: MatchWorkerReply) => self.postMessage(message);
  try {
    const record = await simulateMatch(data.job, {
      yieldEvery: 64,
      openingBonus: true,
      liveDeck: true,
      shouldCancel: () => match.cancelled,
      onProgress: snapshot => send({ type: 'progress', snapshot }),
    });
    send({ type: 'result', record });
  } catch (error) {
    send({ type: 'error', error: error instanceof Error ? error.message : 'No se pudo ejecutar una partida.' });
  } finally {
    active = undefined;
  }
};
