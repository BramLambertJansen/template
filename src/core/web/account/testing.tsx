import { focusManager, onlineManager, QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { createMemoryHistory, createRootRoute, createRouter, RouterContextProvider } from '@tanstack/react-router';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, expect, vi } from 'vitest';
import { createAccountContracts, type Me } from '../../shared/account/contracts.ts';
import { defineAccountPaths } from '../../shared/account/paths.ts';
import { definePermissions } from '../../shared/can.ts';
import { defineRoles } from '../../shared/roles.ts';
import { accountTexts } from '../copy/account.ts';
import { coreErrorTexts } from '../copy/errors.ts';
// Loaded up front, so the first load of the client does not run inside a fake-timer step.
import '../lib/auth.ts';
import { createQueryClient, type QueryClientConfig } from '../lib/query.ts';
import { Button } from '../ui/button.tsx';
import { Input } from '../ui/input.tsx';
import { ToastProvider } from '../ui/toast.tsx';
import { createAccountWeb } from './create-account-web.ts';
import { IdleSignOut } from './idle-sign-out.tsx';
import { AccountProvider } from './provider.tsx';
import { useLogout, useMe } from './queries.ts';

// The account module as a component test in core registers it: base roles, default paths, kit texts. Only from tests
// (dependency-cruiser: testing-alleen-in-tests).
const roles = defineRoles({});

export const accountContracts = createAccountContracts(roles);

const account = createAccountWeb({
  permissions: definePermissions(roles, {}),
  contracts: accountContracts,
  paths: defineAccountPaths({}),
  texts: accountTexts,
  roleLabels: { user: 'User', admin: 'Administrator' },
});

export function TestAccountProvider({ children }: { readonly children: ReactNode }): ReactNode {
  return <AccountProvider account={account}>{children}</AccountProvider>;
}

export const errorTexts = coreErrorTexts;

// Shared by the component tests of spec idle-sign-out.
export const IDLE = 1800;
export const KEY = 'app-last-input';
// 13:00 in Europe/Amsterdam: the end of the first idle time is 13:30.
export const START = new Date('2026-03-10T12:00:00Z').getTime();
export const ENDED = accountTexts.idleSignOut.ended;
export const ME = { id: 'a1', name: 'Bea', email: 'bea@example.test', role: 'user' as const, twoFactor: false };
export const GET_ME = 'GET /api/me';
export const SIGN_OUT = 'POST /api/auth/sign-out';

export const json = (status: number, body: unknown): Promise<Response> =>
  Promise.resolve(new Response(JSON.stringify(body), { status }));

// A reply that waits until the test answers it.
export function held() {
  // Without Promise.withResolvers: a test runs as a browser that lacks it (AC-65).
  let resolve: (response: Response) => void = () => undefined;
  const promise = new Promise<Response>((settle) => {
    resolve = settle;
  });
  return {
    reply: () => promise,
    answer: (status: number, body: unknown) => {
      resolve(new Response(JSON.stringify(body), { status }));
    },
  };
}

export function createServer() {
  const log: { readonly call: string; readonly at: number }[] = [];
  const replies = new Map<string, () => Promise<Response>>([
    [GET_ME, () => json(200, ME)],
    [SIGN_OUT, () => json(200, { success: true })],
  ]);
  vi.stubGlobal('fetch', (input: unknown, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input), window.location.origin);
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    const call = `${method} ${url.pathname}`;
    log.push({ call, at: Date.now() });
    return (replies.get(call) ?? (() => json(404, {})))();
  });
  return {
    on: (call: string, reply: () => Promise<Response>) => replies.set(call, reply),
    count: (call: string) => log.filter((entry) => entry.call === call).length,
    calls: () => log.map((entry) => entry.call),
    lastAt: (call: string) => log.findLast((entry) => entry.call === call)?.at,
    clear: () => {
      log.length = 0;
    },
  };
}

export type Server = ReturnType<typeof createServer>;

function Screens() {
  useMe();
  const logout = useLogout();
  return (
    <main>
      <h1>File overview</h1>
      <Input aria-label="Field" />
      <Button
        onClick={() => {
          logout.mutate();
        }}
      >
        menu-sign-out
      </Button>
    </main>
  );
}

export interface RenderOptions {
  // false: no loadPage prop, so the component does its own full page load through the router.
  readonly stubLoadPage?: boolean;
  readonly queryConfig?: QueryClientConfig;
  // The signed-in user in the cache at the start; ME without it.
  readonly me?: Me;
}

function createTestRouter() {
  return createRouter({
    routeTree: createRootRoute(),
    history: createMemoryHistory({ initialEntries: ['/bestanden'] }),
    defaultErrorComponent: () => null,
  });
}

function createTestClient({ queryConfig, me = ME }: RenderOptions): QueryClient {
  const client = createQueryClient(queryConfig);
  client.setQueryData(['me'], me);
  return client;
}

export async function renderIdle(options: RenderOptions = {}) {
  const client = createTestClient(options);
  const router = createTestRouter();
  const navigate = vi.spyOn(router, 'navigate').mockImplementation(() => Promise.resolve());
  const loadPage = vi.fn<(href: string) => void>();
  const props = options.stubLoadPage === false ? {} : { loadPage };
  const tree = (signedIn: boolean) => (
    <TestAccountProvider>
      <QueryClientProvider client={client}>
        <ToastProvider>
          <RouterContextProvider router={router}>
            {signedIn ? (
              <IdleSignOut idleSeconds={IDLE} {...props}>
                <Screens />
              </IdleSignOut>
            ) : (
              <p>aanmeldscherm</p>
            )}
          </RouterContextProvider>
        </ToastProvider>
      </QueryClientProvider>
    </TestAccountProvider>
  );
  const view = render(tree(true));
  await advance(0);
  const leaveScreens = () => {
    view.rerender(tree(false));
  };
  return { client, router, navigate, loadPage, leaveScreens };
}

export async function advance(seconds: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(seconds * 1000);
    await vi.dynamicImportSettled();
    await vi.advanceTimersByTimeAsync(0);
  });
}

// One second at a time until `done`, at most `maxSeconds`; the test asserts the outcome itself.
export async function advanceUntil(done: () => boolean, maxSeconds: number): Promise<void> {
  for (let second = 0; second < maxSeconds && !done(); second += 1) await advance(1);
}

export async function press(name: string): Promise<void> {
  const button = screen.queryByRole('button', { name });
  expect(button, `button "${name}"`).not.toBeNull();
  if (button !== null) fireEvent.click(button);
  await advance(0);
}

export async function emit(target: EventTarget, event: Event): Promise<void> {
  act(() => {
    target.dispatchEvent(event);
  });
  await advance(0);
}

export function parsedHref(href: unknown): { path: string; search: Record<string, string> } {
  const url = new URL(String(href), 'https://app.test');
  return { path: url.pathname, search: Object.fromEntries(url.searchParams) };
}

export const EXPIRED = { path: '/login', search: { redirect: '/bestanden', sessie: 'verlopen' } };

// jsdom lacks the native dialog methods.
function stubDialogMethods() {
  const names = ['showModal', 'close'] as const;
  const originals = names.map((name) => Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, name));
  beforeAll(() => {
    HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
      this.setAttribute('open', '');
    };
    HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
      this.removeAttribute('open');
      this.dispatchEvent(new Event('close'));
    };
  });
  afterAll(() => {
    names.forEach((name, index) => {
      const original = originals[index];
      if (original === undefined) Reflect.deleteProperty(HTMLDialogElement.prototype, name);
      else Object.defineProperty(HTMLDialogElement.prototype, name, original);
    });
  });
}

export function setupIdleHarness(): void {
  stubDialogMethods();
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'],
    });
    vi.setSystemTime(START);
  });
  afterEach(() => {
    cleanup();
    focusManager.setFocused(undefined);
    onlineManager.setOnline(true);
    vi.useRealTimers();
    vi.doUnmock('../lib/auth.ts');
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
}
