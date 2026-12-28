import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Me } from '../../shared/account/contracts.ts';
import type { IdleClock } from '../lib/idle-clock.ts';
import { Button } from '../ui/button.tsx';
import { Dialog } from '../ui/dialog.tsx';
import { useErrorText } from '../ui/error-texts.tsx';
import { Notice } from '../ui/notice.tsx';
import { PageTitle } from '../ui/page-title.tsx';
import { useFormat, useUiTexts } from '../ui/ui-language.tsx';
import { isLeaving, leaveIfEnded, loadAgainIfLeft, mountIdleExit } from './idle-leave.ts';
import { createOtherWindow } from './other-window.ts';
import { useAccount } from './provider.tsx';
import { sendIdleReport, useWarningSignOut } from './queries.ts';
import { SignInClientNotLoadedError } from './sign-out.ts';
import { createDeviceClock } from './stay-clock.ts';

// Signs the user out after the idle time, with a warning before (spec idle-sign-out).

// A single long timer would not do: a sleeping device pauses it.
const CHECK_MS = 5000;
const INPUT_EVENTS = ['keydown', 'input', 'pointerdown', 'click', 'wheel'] as const;
const CHECK_EVENTS = ['visibilitychange', 'focus', 'pageshow'] as const;

interface Watched {
  readonly client: QueryClient;
  readonly clock: IdleClock;
  readonly onWarning: (endsAt: number | null) => void;
}

// The listeners and the timer of a mounted clock; returns the undo and the check itself.
function watch({ client, clock, onWarning }: Watched) {
  const otherWindow = createOtherWindow();
  const check = (backOnline = false) => {
    if (leaveIfEnded(client)) return;
    onWarning(clock.phase() === 'warning' ? clock.endsAt() : null);
    // A due report and the question of another window are one request.
    if (!otherWindow.open() && !clock.reportDue(backOnline)) return;
    void sendIdleReport(client, clock).then(otherWindow.sending());
  };
  const onCheck = () => {
    check();
  };
  const onStorage = (event: StorageEvent) => {
    otherWindow.heard(event);
    check();
  };
  const onOnline = () => {
    check(true);
  };
  // The phase first: after a sleep the input must not count before the end is noticed.
  const onInput = (event: Event) => {
    if (event instanceof KeyboardEvent && event.repeat) return;
    if (clock.phase() === 'active') clock.input();
    else check();
  };
  for (const name of INPUT_EVENTS) window.addEventListener(name, onInput, { capture: true, passive: true });
  for (const name of CHECK_EVENTS) window.addEventListener(name, onCheck);
  window.addEventListener('storage', onStorage);
  window.addEventListener('online', onOnline);
  const timer = setInterval(onCheck, CHECK_MS);
  check();
  const stop = () => {
    for (const name of INPUT_EVENTS) window.removeEventListener(name, onInput, { capture: true });
    for (const name of CHECK_EVENTS) window.removeEventListener(name, onCheck);
    window.removeEventListener('storage', onStorage);
    window.removeEventListener('online', onOnline);
    clearInterval(timer);
  };
  return { check, stop };
}

interface WarningProps {
  readonly endsAt: number | null; // null: closed
  readonly onStay: () => void;
}

function IdleWarning({ endsAt, onStay }: WarningProps) {
  const { texts } = useAccount();
  const errorText = useErrorText();
  const uiTexts = useUiTexts();
  const format = useFormat();
  const { mutate, reset, isPending, isSuccess, error } = useWarningSignOut();
  const busy = isPending || isSuccess;
  const open = endsAt !== null;
  // The error of an earlier warning does not come back in the next one.
  useEffect(() => {
    if (!open) reset();
  }, [open, reset]);
  return (
    <Dialog
      role="alertdialog"
      open={open}
      onOpenChange={(next) => {
        if (!next) onStay();
      }}
      dismissible={!busy}
      closeLast
      title={texts.idleSignOut.title}
      {...(endsAt === null
        ? {}
        : { description: texts.idleSignOut.description(format.time(new Date(endsAt).toISOString())) })}
      footer={
        <>
          <Button data-autofocus="" disabled={busy} onClick={onStay}>
            {texts.idleSignOut.stay}
          </Button>
          <Button
            variant="outline"
            busy={busy}
            busyLabel={uiTexts.busy}
            onClick={() => {
              mutate();
            }}
          >
            {texts.idleSignOut.signOut}
          </Button>
        </>
      }
    >
      {error === null ? null : (
        <Notice tone="error">
          {error instanceof SignInClientNotLoadedError ? texts.signOut.notLoaded : errorText(error)}
        </Notice>
      )}
    </Dialog>
  );
}

// The only thing on the screen while the tab leaves. All screens are gone by now, so nothing reads the cache anymore.
function Leaving() {
  const { texts } = useAccount();
  const client = useQueryClient();
  const main = useRef<HTMLElement>(null);
  useEffect(() => {
    main.current?.querySelector('h1')?.focus();
    client.clear();
  }, [client]);
  return (
    <main ref={main} className="p-6">
      <PageTitle title={texts.idleSignOut.ended} />
    </main>
  );
}

export interface IdleSignOutProps {
  readonly idleSeconds: number;
  readonly children: ReactNode;
  readonly loadPage?: (href: string) => void; // a test replaces the full page load
}

interface IdleClockSettings {
  readonly idleSeconds: number;
  readonly loadPage: IdleSignOutProps['loadPage'] | undefined;
}

// A page restored from the memory of the browser still holds what it showed: only the text, and load it again.
function useLoadAgainWhenRestored(client: QueryClient, onRestored: (leaving: boolean) => void) {
  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted && loadAgainIfLeft(client)) onRestored(true);
    };
    window.addEventListener('pageshow', onPageShow);
    return () => {
      window.removeEventListener('pageshow', onPageShow);
    };
  }, [client, onRestored]);
}

// Whether this device stays signed in (spec stay-signed-in), from `me` without making a query. While `me` is not there
// (signing out) the last known value holds, so no idle clock comes back and writes the key.
function staysSignedIn(client: QueryClient): () => boolean {
  let known = false;
  return () => {
    const me = client.getQueryData<Me>(['me']);
    if (me !== undefined) known = me.staySignedIn === true;
    return known;
  };
}

function useIdleClock({ idleSeconds, loadPage }: IdleClockSettings) {
  const client = useQueryClient();
  const router = useRouter();
  const { loginHref } = useAccount();
  const [leaving, setLeaving] = useState(() => isLeaving(client));
  const [endsAt, setEndsAt] = useState<number | null>(null);
  const mounted = useRef<{ clock: IdleClock; check: () => void }>(null);
  useLoadAgainWhenRestored(client, setLeaving);
  useEffect(() => {
    if (leaving) return;
    const clock = createDeviceClock({ idleSeconds, stays: staysSignedIn(client) });
    const unmount = mountIdleExit(client, {
      clock,
      signInHref: () => loginHref({ redirect: router.state.location.href, sessie: 'verlopen' }),
      // ignoreBlocker: no question about unsaved changes, and no beforeunload either.
      loadPage:
        loadPage ??
        ((href) => void router.navigate({ href, reloadDocument: true, replace: true, ignoreBlocker: true })),
      onLeaving: () => {
        setLeaving(true);
      },
    });
    const { check, stop } = watch({ client, clock, onWarning: setEndsAt });
    mounted.current = { clock, check };
    return () => {
      stop();
      unmount();
    };
  }, [client, router, loginHref, idleSeconds, loadPage, leaving]);
  // The answer to the warning. The Dialog also reports closing when the code closed it, after newer input of another
  // tab: then the phase is active and nothing happens.
  const stay = () => {
    const clock = mounted.current?.clock;
    if (clock === undefined || leaveIfEnded(client)) return;
    setEndsAt(null);
    if (clock.phase() !== 'warning') return;
    clock.stay();
    void sendIdleReport(client, clock);
  };
  return { leaving, endsAt, stay };
}

export function IdleSignOut({ idleSeconds, children, loadPage }: IdleSignOutProps): ReactNode {
  const { leaving, endsAt, stay } = useIdleClock({ idleSeconds, loadPage });
  if (leaving) return <Leaving />;
  return (
    <>
      {children}
      <IdleWarning endsAt={endsAt} onStay={stay} />
    </>
  );
}
