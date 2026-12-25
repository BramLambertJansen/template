import type { QueryClient } from '@tanstack/react-query';
import { idleKeyRefuses, type IdleClock } from '../lib/idle-clock.ts';
import { sendSignOut } from './sign-out.ts';

// The one way out after the idle time and its state per QueryClient (spec idle-sign-out), so no module singleton is
// needed. Once it has started it does not stop: it ends in a full page load, also when the screens are already gone.

export interface IdleExit {
  readonly clock: IdleClock;
  readonly signInHref: () => string; // with the return path of this moment
  readonly loadPage: (href: string) => void;
  readonly onLeaving: () => void; // the component shows the text
}

interface State {
  exit?: IdleExit | undefined;
  leaving: boolean;
  loadAgain?: () => void;
}

// How long the page load waits for the sign-out.
const SIGN_OUT_WAIT_MS = 5000;

const states = new WeakMap<QueryClient, State>();

function stateOf(client: QueryClient): State {
  const state = states.get(client) ?? { leaving: false };
  states.set(client, state);
  return state;
}

// Returns the undo, which does nothing while leaving.
export function mountIdleExit(client: QueryClient, exit: IdleExit): () => void {
  const state = stateOf(client);
  state.exit = exit;
  return () => {
    if (!state.leaving && state.exit === exit) state.exit = undefined;
  };
}

// False while leaving.
export function isMountedClock(client: QueryClient, clock: IdleClock): boolean {
  const state = stateOf(client);
  return !state.leaving && state.exit?.clock === clock;
}

export function isLeaving(client: QueryClient): boolean {
  return stateOf(client).leaving;
}

async function online(): Promise<void> {
  while (!navigator.onLine) {
    await new Promise((resolve) => {
      window.addEventListener('online', resolve, { once: true });
    });
  }
}

// Without network the page load would end on the error page of the browser.
async function loadWhenOnline(exit: IdleExit, href: string): Promise<void> {
  await online();
  exit.loadPage(href);
}

// One attempt, and not longer than SIGN_OUT_WAIT_MS. A failure changes nothing and never keeps the page load back: the
// browser refuses by itself and the server ends the session.
async function signOutBriefly(clock: IdleClock): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const waited = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, SIGN_OUT_WAIT_MS);
  });
  try {
    await Promise.race([sendSignOut(clock.mustSignOut), waited]);
  } catch {
    // See above.
  } finally {
    clearTimeout(timer);
  }
}

async function finish(exit: IdleExit, href: string): Promise<void> {
  await online();
  await signOutBriefly(exit.clock);
  await loadWhenOnline(exit, href);
}

function markLeaving(state: State, exit: IdleExit, href: string): void {
  state.leaving = true;
  state.loadAgain = () => void loadWhenOnline(exit, href);
}

// For a page that the browser brings back from its memory after leaving: loads it again. False if the tab never left.
export function loadAgainIfLeft(client: QueryClient): boolean {
  const { loadAgain } = stateOf(client);
  loadAgain?.();
  return loadAgain !== undefined;
}

// Starts the way out; true if it has started. Synchronous, so whoever notices the end first is the only one to start it.
export function leaveIfEnded(client: QueryClient): boolean {
  const state = stateOf(client);
  if (state.leaving) return true;
  const { exit } = state;
  // phase() reads the key first: newer input of another tab means still signed in.
  if (exit?.clock.phase() !== 'ended') return false;
  const href = exit.signInHref();
  markLeaving(state, exit, href);
  exit.onLeaving();
  void finish(exit, href);
  return true;
}

// After "Uitloggen": the same full page load. The warning shows that it is busy until then; without network the load has
// to wait, so the text takes the place of the screens.
export function leaveSignedOut(client: QueryClient, href: string): void {
  const state = stateOf(client);
  const { exit } = state;
  if (state.leaving || exit === undefined) return;
  markLeaving(state, exit, href);
  if (!navigator.onLine) exit.onLeaving();
  void loadWhenOnline(exit, href);
}

// For meQuery: with a mounted clock it asks that clock; on a fresh page the stored key says whether the time is up.
export function refusesMe(client: QueryClient): boolean {
  const { exit, leaving } = stateOf(client);
  if (leaving || exit !== undefined) return leaveIfEnded(client);
  return idleKeyRefuses();
}
