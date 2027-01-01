import { useCallback, useEffect, useRef } from 'react';

const SUCCESS_MS = 5000;

export type HoldKind = 'hover' | 'focus';

const holdKey = (id: number, kind: HoldKind) => `${String(id)}:${kind}`;

interface Countdown {
  handle: ReturnType<typeof setTimeout> | null;
  remaining: number;
  startedAt: number;
}

// The part of the time that is left, from 1 to 0.
function partLeft({ handle, remaining, startedAt }: Countdown): number {
  const spent = handle === null ? 0 : Date.now() - startedAt;
  return Math.max(0, remaining - spent) / SUCCESS_MS;
}

// The lines of the success toasts. They have no time of their own: while a countdown runs, every frame sets
// --toast-left on each line from that countdown.
function useToastLines(countdowns: ReadonlyMap<number, Countdown>) {
  const lines = useRef(new Map<number, HTMLElement>());
  const frame = useRef<number | null>(null);

  const paint = useCallback(() => {
    for (const [id, line] of lines.current) {
      const countdown = countdowns.get(id);
      // A leaving message has no countdown any more: its line stays as it is.
      if (countdown !== undefined) line.style.setProperty('--toast-left', String(partLeft(countdown)));
    }
  }, [countdowns]);

  const stop = useCallback(() => {
    if (frame.current !== null) globalThis.cancelAnimationFrame(frame.current);
    frame.current = null;
  }, []);

  // Starts the one loop where a countdown runs and ends it where the last one stops.
  const sync = useCallback(() => {
    if (![...countdowns.values()].some((countdown) => countdown.handle !== null)) {
      stop();
      return;
    }
    const tick = () => {
      frame.current = globalThis.requestAnimationFrame(tick);
      paint();
    };
    frame.current ??= globalThis.requestAnimationFrame(tick);
  }, [countdowns, paint, stop]);

  const watchLine = useCallback((id: number, line: HTMLElement) => {
    line.style.setProperty('--toast-left', '1');
    lines.current.set(id, line);
    return () => {
      lines.current.delete(id);
    };
  }, []);

  return { paint, sync, stop, watchLine };
}

// The clock of the success toasts: one countdown each, and what stops, goes on or ends them. `holds` remembers per key
// which toast a hold belongs to; while there is one, nothing runs.
function useClock(expire: (id: number) => void) {
  const countdowns = useRef(new Map<number, Countdown>());
  const holds = useRef(new Map<string, number>());
  const { paint, sync, stop, watchLine } = useToastLines(countdowns.current);

  const forget = useCallback(
    (id: number) => {
      clearTimeout(countdowns.current.get(id)?.handle ?? undefined);
      countdowns.current.delete(id);
      for (const [key, owner] of holds.current) if (owner === id) holds.current.delete(key);
      sync();
    },
    [sync],
  );

  const run = useCallback(
    (id: number, countdown: Countdown) => {
      countdown.startedAt = Date.now();
      countdown.handle = setTimeout(() => {
        forget(id);
        expire(id);
      }, countdown.remaining);
      sync();
    },
    [forget, expire, sync],
  );

  const suspend = useCallback(() => {
    for (const countdown of countdowns.current.values()) {
      if (countdown.handle === null) continue;
      clearTimeout(countdown.handle);
      countdown.handle = null;
      countdown.remaining = Math.max(0, countdown.remaining - (Date.now() - countdown.startedAt));
    }
    sync();
    paint();
  }, [sync, paint]);

  const resume = useCallback(() => {
    for (const [id, countdown] of countdowns.current) if (countdown.handle === null) run(id, countdown);
  }, [run]);

  const start = useCallback(
    (id: number) => {
      if (countdowns.current.has(id)) return;
      const countdown: Countdown = { handle: null, remaining: SUCCESS_MS, startedAt: 0 };
      countdowns.current.set(id, countdown);
      if (holds.current.size === 0) run(id, countdown);
    },
    [run],
  );

  useEffect(() => {
    const pending = countdowns.current;
    return () => {
      for (const countdown of pending.values()) clearTimeout(countdown.handle ?? undefined);
      pending.clear();
      stop();
    };
  }, [stop]);

  return { countdowns, holds, forget, suspend, resume, start, watchLine };
}

// The countdowns of the success toasts. While something holds (mouse or focus on a toast) all countdowns pause; on
// release they continue with the remaining time. A toast that closes or drops out through the maximum (React then sends
// no mouseleave or blur) keeps nothing paused.
export function useCountdowns(expire: (id: number) => void) {
  const { countdowns, holds, forget, suspend, resume, start, watchLine } = useClock(expire);

  // Ends the countdown and the holds of one toast, e.g. when it is closed.
  const drop = useCallback(
    (id: number) => {
      const held = holds.current.size > 0;
      forget(id);
      if (held && holds.current.size === 0) resume();
    },
    [holds, forget, resume],
  );

  // The same for every toast that is no longer in the list (the maximum or clear() removed it).
  const prune = useCallback(
    (alive: ReadonlySet<number>) => {
      for (const id of [...countdowns.current.keys(), ...holds.current.values()]) if (!alive.has(id)) drop(id);
    },
    [countdowns, holds, drop],
  );

  const hold = useCallback(
    (id: number, kind: HoldKind) => {
      if (holds.current.size === 0) suspend();
      holds.current.set(holdKey(id, kind), id);
    },
    [holds, suspend],
  );

  const release = useCallback(
    (id: number, kind: HoldKind) => {
      if (holds.current.delete(holdKey(id, kind)) && holds.current.size === 0) resume();
    },
    [holds, resume],
  );

  return { start, drop, prune, hold, release, watchLine };
}
