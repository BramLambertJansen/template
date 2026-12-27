// The clock of the automatic sign-out, without React (spec idle-sign-out): phase, the stored key, when a report is due.
// Small: meQuery pulls it into the entry.
import { isValidSessionIdle, SESSION_IDLE_WARNING_SECONDS, sessionRefreshSeconds } from '../../shared/limits.ts';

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

// The one localStorage key: `<A in epoch ms>:<I in seconds>`, no token and no user (R-AUTH-02).
const STORAGE_KEY = 'app-last-input';
const WRITE_EVERY_MS = 1000;
// After an answer to the warning a failed report does not wait for R: the server session can be about to end.
const RETRY_ANSWER_MS = 5000;

interface Stored {
  readonly at: number;
  readonly idleSeconds: number;
}

// null: no key, or text of another shape (someone edited it). undefined: storage does not work.
function readKey(): Stored | null | undefined {
  try {
    const parts = /^(\d+):(\d+)$/.exec(localStorage.getItem(STORAGE_KEY) ?? '');
    const idleSeconds = Number(parts?.[2]);
    return parts === null || !isValidSessionIdle(idleSeconds) ? null : { at: Number(parts[1]), idleSeconds };
  } catch {
    return undefined;
  }
}

function writeKey({ at, idleSeconds }: Stored): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, `${String(at)}:${String(idleSeconds)}`);
    return true;
  } catch {
    return false;
  }
}

// The key is between I and 2I old: the session ended in this browser. After 2I the server has ended it itself.
export function idleKeyRefuses(now: number = Date.now()): boolean {
  const stored = readKey();
  if (stored === null || stored === undefined) return false;
  const age = now - stored.at;
  return age >= stored.idleSeconds * 1000 && age < 2 * stored.idleSeconds * 1000;
}

// The key, or all of localStorage (a null key), was removed in another window: it signed out or signed in.
export function removesIdleKey({ key, newValue }: StorageEvent): boolean {
  return key === null || (key === STORAGE_KEY && newValue === null);
}

export function clearIdleKey(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage does not work, so there is no key either.
  }
}

// Another window only hears a removal when the key was there, also when no window has an idle time (spec
// stay-signed-in). The text is of no other shape, so it counts as no key, and nothing is decided on it.
const STAY_VALUE = 'stay';

export function writeStayKey(): void {
  try {
    if (localStorage.getItem(STORAGE_KEY) !== STAY_VALUE) localStorage.setItem(STORAGE_KEY, STAY_VALUE);
  } catch {
    // Storage does not work, so there is no key to hear about.
  }
}

interface Clocks {
  readonly wallNow: () => number;
  readonly monotonicNow: () => number;
}

// A, shared with the other tabs through the key; without usable storage it lives only here, in the mounted clock.
function createLastInput(idleSeconds: number, { wallNow, monotonicNow }: Clocks) {
  let at = wallNow();
  let learned = monotonicNow();
  let seen: number | undefined; // the stored value this tab last read or wrote
  let written = Number.NEGATIVE_INFINITY;
  let writeFailed = false;
  const write = () => {
    writeFailed = !writeKey({ at, idleSeconds });
    if (writeFailed) return;
    seen = at;
    written = monotonicNow();
  };
  // Takes over a value that changed. The same value again is no news, also when the clock of the device went back.
  const read = () => {
    const stored = readKey();
    if (stored === null || stored === undefined || stored.at === seen) return stored;
    seen = stored.at;
    at = Math.min(stored.at, wallNow());
    learned = monotonicNow();
    return stored;
  };
  const set = (now: boolean) => {
    at = wallNow();
    learned = monotonicNow();
    // At most one write per second while typing; a key that is gone is written again at once.
    if (now || monotonicNow() - written >= WRITE_EVERY_MS || readKey() === null) write();
  };
  const stored = readKey();
  // On mount: opening a tab is no input, so a key of at most 2I old stays.
  if (stored === null || stored === undefined || wallNow() - stored.at > 2 * idleSeconds * 1000) write();
  else read();
  return {
    read,
    set,
    at: () => at,
    // The larger of the two: the monotonic clock stands still during sleep, the wall clock can go back.
    elapsed: () => Math.max(wallNow() - at, monotonicNow() - learned),
    writeFailed: () => writeFailed,
  };
}

// Due while the last successful report was sent before A + R, and at least R after the previous attempt. After an answer
// to the warning that is 5 s, until a report sent since then gets through and at most as long as a warning lasts.
function createReports(refreshMs: number, lastInput: () => number, { wallNow, monotonicNow }: Clocks) {
  const moment = () => ({ wall: wallNow(), mono: monotonicNow() });
  const since = ({ wall, mono }: ReturnType<typeof moment>) => Math.max(wallNow() - wall, monotonicNow() - mono);
  let attempt: ReturnType<typeof moment> | undefined;
  let answer: ReturnType<typeof moment> | undefined; // to the warning
  let answered = Number.NEGATIVE_INFINITY;
  const gap = () => {
    const retrying =
      answer !== undefined && answered < answer.wall && since(answer) < SESSION_IDLE_WARNING_SECONDS * 1000;
    return retrying ? RETRY_ANSWER_MS : refreshMs;
  };
  return {
    // `answered > wallNow()`: the clock of the device went back, so that moment says nothing anymore.
    due: (backOnline = false) =>
      (answered > wallNow() || answered < lastInput() + refreshMs) &&
      (backOnline || attempt === undefined || since(attempt) >= gap()),
    stayed: () => {
      answer = moment();
    },
    sent: () => {
      attempt = moment();
      return attempt.wall;
    },
    answered: (sentAt: number) => {
      answered = Math.max(answered, sentAt);
    },
  };
}

export function createIdleClock(options: IdleClockOptions): IdleClock {
  const { idleSeconds, wallNow = () => Date.now(), monotonicNow = () => performance.now() } = options;
  const clocks = { wallNow, monotonicNow };
  const lastInput = createLastInput(idleSeconds, clocks);
  const reports = createReports(sessionRefreshSeconds(idleSeconds) * 1000, lastInput.at, clocks);
  const phase = (): IdlePhase => {
    lastInput.read();
    const elapsed = lastInput.elapsed();
    if (elapsed >= idleSeconds * 1000) return 'ended';
    return elapsed >= (idleSeconds - SESSION_IDLE_WARNING_SECONDS) * 1000 ? 'warning' : 'active';
  };
  return {
    phase,
    endsAt: () => lastInput.at() + idleSeconds * 1000,
    input: () => {
      if (phase() === 'active') lastInput.set(false);
    },
    stay: () => {
      if (phase() !== 'warning') return;
      lastInput.set(true);
      reports.stayed();
    },
    mustSignOut: () => {
      const stored = lastInput.read();
      if (stored === undefined) return true;
      // A removed key is a sign-out or a new sign-in in another tab, unless this tab could never write it.
      if (stored === null) return lastInput.writeFailed();
      return lastInput.elapsed() >= idleSeconds * 1000;
    },
    reportDue: reports.due,
    reportSent: reports.sent,
    reportAnswered: reports.answered,
  };
}
