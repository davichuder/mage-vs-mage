import { planBatch, simulateMatch } from './simulation.ts';
import type { BatchConfig } from './simulation.ts';
import type { BatchMessage } from './batch-session.ts';

let cancelled = false;
self.onmessage = (event: MessageEvent<{ type: 'start'; config: BatchConfig } | { type: 'cancel' }>) => {
  if (event.data.type === 'cancel') { cancelled = true; return; }
  const config = event.data.config;
  const send = (message: BatchMessage) => self.postMessage(message);
  void (async () => {
    try {
      for (const job of planBatch(config)) {
        await new Promise<void>(resolve => setTimeout(resolve, 0));
        if (cancelled) break;
        send({ type: 'started', job });
        const record = await simulateMatch(job, { shouldCancel: () => cancelled, onProgress: snapshot => send({ type: 'progress', snapshot }) });
        send({ type: 'result', record });
        if (cancelled) break;
      }
      send({ type: 'done' });
    } catch (error) {
      send({ type: 'error', error: error instanceof Error ? error.message : 'Unknown worker failure' });
    }
  })();
};
