// The clock of the automatic sign-out, without React (spec idle-sign-out): phase, the stored key, when a report is due.
// Stub (test plan of that spec): the signatures are final, nothing is built yet.
import { notBuilt } from '../../shared/not-built.ts';

export type IdlePhase = 'active' | 'warning' | 'ended';

export interface IdleClockOptions {
  readonly idleSeconds: number;
  readonly wallNow?: () => number; // Date.now
  readonly monotonicNow?: () => number; // performance.now
}

export interface IdleClock {
  readonly phase: () => IdlePhase; // reads the key first
  readonly endsAt: () => number; // A + I in epoch ms
  readonly input: () => void; // counts only in the phase active
  readonly stay: () => void; // the answer; counts only in the phase warning
  readonly mustSignOut: () => boolean; // the key still says ended, or storage does not work
  readonly reportDue: (backOnline?: boolean) => boolean; // backOnline: without waiting for R
  readonly reportSent: () => number; // notes the attempt; gives the moment of sending
  readonly reportAnswered: (sentAt: number) => void;
}

const nothing = (): void => undefined;

export function createIdleClock(options: IdleClockOptions): IdleClock {
  notBuilt(options);
  return {
    phase: () => 'active',
    endsAt: () => 0,
    input: nothing,
    stay: nothing,
    mustSignOut: () => false,
    reportDue: () => false,
    reportSent: () => 0,
    reportAnswered: nothing,
  };
}

// The key is between I and 2I old.
export function idleKeyRefuses(now?: number): boolean {
  notBuilt(now);
  return false;
}

export function clearIdleKey(): void {
  // Stub: there is no key yet.
}
