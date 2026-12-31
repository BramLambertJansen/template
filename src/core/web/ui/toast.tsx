import { X } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useUiTexts } from './ui-language.tsx';
import { Button } from './button.tsx';

// Toast: short feedback after an action ("gelukt" or "fout"). Context without a global store: ToastProvider sits in the
// app root and renders the toasts itself, once for the whole app and after its children, so a toast survives a shell
// change (spec schillen), except when the signed-in layout goes away: it then calls clear(), as on another user. Toaster is internal: a separate <Toaster /> would give duplicate toasts. The list has
// data-toaster for tests, no role or aria-live (see below). Toasts follow the theme of the document. Success is a
// polite status message (role=status, polite), an error is announced right away (role=alert, assertive). The role sits
// on the card and there is no aria-live container around it: a role inside an aria-live region makes NVDA announce the
// toast twice. Timing (WCAG 2.2.1): a success disappears after 5 s and pauses while the mouse is over it or the focus
// is in it; an error does not disappear by itself but stays until the user closes it (or the maximum of three pushes it
// out).
type ToastTone = 'success' | 'error';

interface ToastItem {
  readonly id: number;
  readonly tone: ToastTone;
  readonly message: string;
}

interface ToastApi {
  readonly success: (message: string) => void;
  readonly error: (message: string) => void;
  // Removes every message, e.g. because another user is signed in.
  readonly clear: () => void;
}

type HoldKind = 'hover' | 'focus';

interface ToastState {
  readonly toasts: readonly ToastItem[];
  readonly dismiss: (id: number) => void;
  readonly hold: (id: number, kind: HoldKind) => void;
  readonly release: (id: number, kind: HoldKind) => void;
}

const MAX_TOASTS = 3;
const SUCCESS_MS = 5000;

const ToastApiContext = createContext<ToastApi | null>(null);
// Without a provider the list is empty; only useToast throws.
const ToastStateContext = createContext<ToastState>({
  toasts: [],
  dismiss: () => undefined,
  hold: () => undefined,
  release: () => undefined,
});

const holdKey = (id: number, kind: HoldKind) => `${String(id)}:${kind}`;

interface Countdown {
  handle: ReturnType<typeof setTimeout> | null;
  remaining: number;
  startedAt: number;
}

// The countdowns of the success toasts. While something holds (mouse or focus on a toast) all countdowns pause; on
// release they continue with the remaining time. `holds` remembers per key which toast it belongs to, so a toast that
// closes or drops out through the maximum (React then sends no mouseleave or blur) keeps nothing paused.
function useCountdowns(remove: (id: number) => void) {
  const countdowns = useRef(new Map<number, Countdown>());
  const holds = useRef(new Map<string, number>());

  const forget = useCallback((id: number) => {
    clearTimeout(countdowns.current.get(id)?.handle ?? undefined);
    countdowns.current.delete(id);
    for (const [key, owner] of holds.current) if (owner === id) holds.current.delete(key);
  }, []);

  const run = useCallback(
    (id: number, countdown: Countdown) => {
      countdown.startedAt = Date.now();
      countdown.handle = setTimeout(() => {
        forget(id);
        remove(id);
      }, countdown.remaining);
    },
    [forget, remove],
  );

  const suspend = useCallback(() => {
    for (const countdown of countdowns.current.values()) {
      if (countdown.handle === null) continue;
      clearTimeout(countdown.handle);
      countdown.handle = null;
      countdown.remaining = Math.max(0, countdown.remaining - (Date.now() - countdown.startedAt));
    }
  }, []);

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

  const dismiss = useCallback(
    (id: number) => {
      const held = holds.current.size > 0;
      forget(id);
      if (held && holds.current.size === 0) resume();
      remove(id);
    },
    [forget, resume, remove],
  );

  // Clears the countdowns and holds of toasts that are no longer in the list (the maximum dropped them).
  const prune = useCallback(
    (alive: ReadonlySet<number>) => {
      const held = holds.current.size > 0;
      for (const id of [...countdowns.current.keys(), ...holds.current.values()]) if (!alive.has(id)) forget(id);
      if (held && holds.current.size === 0) resume();
    },
    [forget, resume],
  );

  const hold = useCallback(
    (id: number, kind: HoldKind) => {
      if (holds.current.size === 0) suspend();
      holds.current.set(holdKey(id, kind), id);
    },
    [suspend],
  );

  const release = useCallback(
    (id: number, kind: HoldKind) => {
      if (holds.current.delete(holdKey(id, kind)) && holds.current.size === 0) resume();
    },
    [resume],
  );

  useEffect(() => {
    const pending = countdowns.current;
    return () => {
      for (const countdown of pending.values()) clearTimeout(countdown.handle ?? undefined);
      pending.clear();
    };
  }, []);

  return { start, dismiss, prune, hold, release };
}

/** @purpose Shows short floating messages about a result; a screen calls useToast for one. Also: snackbar, popup notification, saved, feedback. */
export function ToastProvider({ children }: { readonly children: ReactNode }) {
  const [toasts, setToasts] = useState<readonly ToastItem[]>([]);
  const nextId = useRef(0);

  const remove = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);
  const { start, dismiss, prune, hold, release } = useCountdowns(remove);

  useEffect(() => {
    prune(new Set(toasts.map((toast) => toast.id)));
    for (const toast of toasts) if (toast.tone === 'success') start(toast.id);
  }, [toasts, prune, start]);

  const add = useCallback((tone: ToastTone, message: string) => {
    const id = nextId.current++;
    setToasts((current) => [...current, { id, tone, message }].slice(-MAX_TOASTS));
  }, []);

  const clear = useCallback(() => {
    setToasts((current) => (current.length === 0 ? current : []));
  }, []);

  const api = useMemo<ToastApi>(
    () => ({
      success: (message) => {
        add('success', message);
      },
      error: (message) => {
        add('error', message);
      },
      clear,
    }),
    [add, clear],
  );
  const state = useMemo<ToastState>(() => ({ toasts, dismiss, hold, release }), [toasts, dismiss, hold, release]);

  return (
    <ToastApiContext.Provider value={api}>
      <ToastStateContext.Provider value={state}>
        {children}
        <Toaster />
      </ToastStateContext.Provider>
    </ToastApiContext.Provider>
  );
}

export function useToast(): ToastApi {
  const api = useContext(ToastApiContext);
  if (api === null) throw new Error('useToast must be used within a ToastProvider');
  return api;
}

function ToastCard({ toast }: { readonly toast: ToastItem }) {
  const { dismiss, hold, release } = useContext(ToastStateContext);
  const uiTexts = useUiTexts();
  const isError = toast.tone === 'error';
  return (
    <div
      role={isError ? 'alert' : 'status'}
      onMouseEnter={() => {
        hold(toast.id, 'hover');
      }}
      onMouseLeave={() => {
        release(toast.id, 'hover');
      }}
      onFocus={() => {
        hold(toast.id, 'focus');
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) release(toast.id, 'focus');
      }}
      className={
        isError
          ? 'pointer-events-auto flex items-start gap-2 rounded-toast border-toast border-destructive bg-popover py-2.5 ps-4 pe-2.5 text-sm font-medium text-destructive shadow-toast'
          : 'pointer-events-auto flex items-start gap-2 rounded-toast border-toast border-border bg-popover py-2.5 ps-4 pe-2.5 text-sm text-popover-foreground shadow-toast'
      }
    >
      <span className="min-w-0 flex-1 self-center break-words">{toast.message}</span>
      <Button
        variant="ghost"
        size="icon"
        aria-label={uiTexts.close}
        onClick={() => {
          dismiss(toast.id);
        }}
      >
        <X aria-hidden="true" />
      </Button>
    </div>
  );
}

function Toaster() {
  const { toasts } = useContext(ToastStateContext);
  const successes = toasts.filter((toast) => toast.tone === 'success');
  const errors = toasts.filter((toast) => toast.tone === 'error');
  return (
    <div
      data-toaster=""
      className="pointer-events-none fixed inset-x-4 bottom-4 z-toast flex flex-col items-end gap-2 sm:start-auto sm:w-96 print:hidden"
    >
      <div className="flex w-full flex-col gap-2">
        {successes.map((toast) => (
          <ToastCard key={toast.id} toast={toast} />
        ))}
      </div>
      <div className="flex w-full flex-col gap-2">
        {errors.map((toast) => (
          <ToastCard key={toast.id} toast={toast} />
        ))}
      </div>
    </div>
  );
}
