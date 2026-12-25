import type { QueryClient } from '@tanstack/react-query';
import { notBuilt } from '../../shared/not-built.ts';
import type { IdleClock } from '../lib/idle-clock.ts';

// The one way out after the idle time and its state per QueryClient (spec idle-sign-out). Stub (test plan of that
// spec): the signatures are final, nothing is built yet.

export interface IdleExit {
  readonly clock: IdleClock;
  readonly signInHref: () => string; // with the return path of this moment
  readonly loadPage: (href: string) => void;
  readonly onLeaving: () => void; // the component shows the text
}

// Returns the undo, which does nothing while leaving.
export function mountIdleExit(client: QueryClient, exit: IdleExit): () => void {
  notBuilt(client, exit);
  return () => undefined;
}

// False while leaving.
export function isMountedClock(client: QueryClient, clock: IdleClock): boolean {
  notBuilt(client, clock);
  return false;
}

export function isLeaving(client: QueryClient): boolean {
  notBuilt(client);
  return false;
}

// Starts the way out; true if it has started.
export function leaveIfEnded(client: QueryClient): boolean {
  notBuilt(client);
  return false;
}

// After "Uitloggen".
export function leaveSignedOut(client: QueryClient, href: string): void {
  notBuilt(client, href);
}

// For meQuery, with or without a mounted clock.
export function refusesMe(client: QueryClient): boolean {
  notBuilt(client);
  return false;
}
