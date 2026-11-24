import { chooseVeryHardAction } from './very-hard.ts';
import type { MediumObservation } from './types.ts';

self.onmessage = (event: MessageEvent<MediumObservation>) => {
  try {
    self.postMessage({ action: chooseVeryHardAction(event.data, Math.random) });
  } catch {
    self.postMessage({ error: 'decision failed' });
  }
};
