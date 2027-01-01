import { X } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useUiTexts } from './ui-language.tsx';
import { Button } from './button.tsx';
import { cn } from './cn.ts';
import { useCountdowns, type HoldKind } from '../lib/toast-countdowns.ts';
import { useLeaving, useReturnFocus } from '../lib/toast-focus.ts';

// Toast: short feedback after an action ("gelukt" or "fout"). Context without a global store: ToastProvider sits in the
// app root and renders the toasts itself, once for the whole app and after its children, so a toast survives a shell
// change (spec schillen), except when the signed-in layout goes away: it then calls clear(), as on another user. Toaster is internal: a separate <Toaster /> would give duplicate toasts. The list has
// data-toaster for tests, no role or aria-live (see below). Toasts follow the theme of the document. Success is a
// polite status message (role=status, polite), an error is announced right away (role=alert, assertive). The role sits
// on the card and there is no aria-live container around it: a role inside an aria-live region makes NVDA announce the
// toast twice. Timing (WCAG 2.2.1): a success leaves after 5 s and pauses while the mouse is over it or the focus
// is in it; an error does not leave by itself but stays until the user closes it (only a fourth error pushes out the
// oldest). A toast that leaves slides out first (spec loading-and-messages).
type ToastTone = 'success' | 'error';

interface ToastItem {
  readonly id: number;
  readonly tone: ToastTone;
  readonly message: string;
  readonly leaving: boolean;
}

interface ToastApi {
  readonly success: (message: string) => void;
  readonly error: (message: string) => void;
  // Removes every message, e.g. because another user is signed in.
  readonly clear: () => void;
}

interface ToastState {
  readonly toasts: readonly ToastItem[];
  readonly dismiss: (id: number) => void;
  readonly remove: (id: number) => void;
  readonly hold: (id: number, kind: HoldKind) => void;
  readonly release: (id: number, kind: HoldKind) => void;
  readonly watchLine: (id: number, line: HTMLElement) => () => void;
  readonly focus: ReturnType<typeof useReturnFocus>;
}

const MAX_TOASTS = 3;

// The list after `added` came (spec loading-and-messages): an error never makes room for a success. Only more than three
// errors push out the oldest error; then the oldest successes go, never the one that just came. Leaving ones do not count.
function withinMaximum(toasts: readonly ToastItem[], added: ToastItem): readonly ToastItem[] {
  const staying = toasts.filter((toast) => !toast.leaving);
  const errors = staying.filter((toast) => toast.tone === 'error');
  const out = new Set(errors.slice(0, Math.max(0, errors.length - MAX_TOASTS)).map((toast) => toast.id));
  for (const toast of staying) {
    if (staying.length - out.size <= MAX_TOASTS) break;
    if (toast.tone === 'success' && toast !== added) out.add(toast.id);
  }
  return toasts.filter((toast) => !out.has(toast.id));
}

const ToastApiContext = createContext<ToastApi | null>(null);
// Only Toaster and ToastCard read this, both inside the provider.
const ToastStateContext = createContext<ToastState | null>(null);

function useToastState(): ToastState {
  const state = useContext(ToastStateContext);
  if (state === null) throw new Error('only within a ToastProvider');
  return state;
}

function useToasts() {
  const [toasts, setToasts] = useState<readonly ToastItem[]>([]);
  const nextId = useRef(0);

  const remove = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);
  const leave = useCallback((id: number) => {
    setToasts((current) => current.map((toast) => (toast.id === id ? { ...toast, leaving: true } : toast)));
  }, []);
  const add = useCallback((tone: ToastTone, message: string) => {
    const toast = { id: nextId.current++, tone, message, leaving: false };
    setToasts((current) => withinMaximum([...current, toast], toast));
  }, []);
  const empty = useCallback(() => {
    setToasts((current) => (current.length === 0 ? current : []));
  }, []);

  return { toasts, add, leave, remove, empty };
}

/** @purpose Shows short floating messages about a result; a screen calls useToast for one. Also: snackbar, popup notification, saved, feedback. */
export function ToastProvider({ children }: { readonly children: ReactNode }) {
  const { toasts, add, leave, remove, empty } = useToasts();
  const focus = useReturnFocus(toasts);
  // A message goes by its time or by a click; only the maximum pushes one out.
  const sendOff = useCallback(
    (id: number) => {
      focus.forget(id);
      leave(id);
    },
    [focus, leave],
  );
  const { start, drop, prune, hold, release, watchLine } = useCountdowns(sendOff);

  useEffect(() => {
    const staying = toasts.filter((toast) => !toast.leaving);
    prune(new Set(staying.map((toast) => toast.id)));
    for (const toast of staying) if (toast.tone === 'success') start(toast.id);
  }, [toasts, prune, start]);

  const dismiss = useCallback(
    (id: number) => {
      drop(id);
      sendOff(id);
    },
    [drop, sendOff],
  );

  const api = useMemo<ToastApi>(
    () => ({
      success: (message) => {
        add('success', message);
      },
      error: (message) => {
        add('error', message);
      },
      clear: () => {
        focus.forget();
        empty();
      },
    }),
    [add, empty, focus],
  );
  const state = useMemo<ToastState>(
    () => ({ toasts, dismiss, remove, hold, release, watchLine, focus }),
    [toasts, dismiss, remove, hold, release, watchLine, focus],
  );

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
  const { dismiss, remove, hold, release, focus, watchLine } = useToastState();
  const uiTexts = useUiTexts();
  const card = useLeaving(toast.id, toast.leaving, remove);
  // The line of a success message: the countdown sets --toast-left on it.
  const watch = useCallback((line: HTMLSpanElement) => watchLine(toast.id, line), [toast.id, watchLine]);
  const isError = toast.tone === 'error';
  // A leaving message takes no pause.
  const pause = (kind: HoldKind) => {
    if (!toast.leaving) hold(toast.id, kind);
  };
  return (
    <div
      ref={card}
      role={isError ? 'alert' : 'status'}
      inert={toast.leaving}
      data-leaving={toast.leaving ? '' : undefined}
      onMouseEnter={() => {
        pause('hover');
      }}
      onMouseLeave={() => {
        release(toast.id, 'hover');
      }}
      onFocus={(event) => {
        focus.enter(toast.id, event);
        pause('focus');
      }}
      onBlur={(event) => {
        if (event.currentTarget.contains(event.relatedTarget)) return;
        focus.leave(event);
        release(toast.id, 'focus');
      }}
      className={cn(
        'toast-motion pointer-events-auto relative flex items-start gap-2 rounded-toast border-toast bg-popover py-2.5 ps-4 pe-2.5 text-sm shadow-toast',
        isError ? 'border-destructive font-medium text-destructive' : 'border-border text-popover-foreground',
      )}
    >
      <span className="min-w-0 flex-1 self-center break-words">{toast.message}</span>
      <Button
        variant="ghost"
        size="icon"
        aria-label={uiTexts.close}
        onClick={(event) => {
          dismiss(toast.id);
          // A click without a press of a pointer, on the button with the focus: Enter or Space.
          if (event.detail === 0 && document.activeElement === event.currentTarget) focus.goBack();
        }}
      >
        <X aria-hidden="true" />
      </Button>
      {isError ? null : (
        <span ref={watch} aria-hidden="true" data-toast-line="" className="toast-line absolute inset-x-5 bottom-1.5">
          <span className="toast-line-fill" />
        </span>
      )}
    </div>
  );
}

function Toaster() {
  const { toasts } = useToastState();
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
