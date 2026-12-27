import type { IdleClock } from '../lib/idle-clock.ts';

// The idle clock that can stand still on a device with "stay signed in" (spec stay-signed-in).
export function createDeviceClock(options: {
  readonly idleSeconds: number;
  readonly stays: () => boolean; // asked at every call
}): IdleClock {
  Boolean(options); // stub: not used yet
  throw new Error('not implemented');
}
