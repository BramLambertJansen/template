import { inspect } from 'node:util';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { SESSION_ABSOLUTE_SECONDS } from '../../shared/limits.ts';
import { unsafeCast } from '../../shared/unsafe-cast.ts';
import { authGateway, type Auth } from './auth.ts';
import { dropRejectedSession } from './session-guard.ts';
import { createStaySignedIn } from './stay-signed-in.ts';

// Spec stay-signed-in: the rules that need a failing or a lying dependency, so without a database. The cookie functions
// of Better Auth are the boundary: what core hands them is what goes to the browser.
const cookies = vi.hoisted(() => ({ set: vi.fn(), delete: vi.fn() }));
vi.mock('better-auth/cookies', async (original) => ({
  ...(await original<typeof import('better-auth/cookies')>()),
  setSessionCookie: cookies.set,
  deleteSessionCookie: cookies.delete,
}));

afterEach(() => {
  vi.restoreAllMocks();
  cookies.set.mockReset();
  cookies.delete.mockReset();
});

type HookContext = Parameters<typeof dropRejectedSession>[0];

const EMAIL = 'secret.person@template.test';
const TOKEN = 'token-that-stays-out-of-the-log';
const NOW = Date.now();

function makeContext(update: (token: string, data: object) => Promise<unknown>) {
  const newSession = {
    session: { id: 's-1', token: TOKEN, userId: 'u-1', createdAt: new Date(NOW), updatedAt: new Date(NOW) },
    user: { id: 'u-1', email: EMAIL, name: 'Someone' },
  };
  const updateSession = vi.fn(update);
  const warn = vi.fn();
  const context = {
    newSession,
    internalAdapter: { updateSession },
    logger: { warn, error: vi.fn(), info: vi.fn(), debug: vi.fn() },
    setNewSession: vi.fn((next: typeof newSession) => {
      context.newSession = next;
    }),
  };
  const ctx = unsafeCast<HookContext>({ path: '/sign-in/email', context }, 'test: only what makeLong reads');
  return { ctx, context, newSession, updateSession, warn };
}

const updated = (token: string, data: object) =>
  Promise.resolve({ id: 's-1', token, userId: 'u-1', createdAt: new Date(NOW), ...data });

async function makeLong(ctx: HookContext, requiresMfa: (userId: string) => Promise<boolean>): Promise<void> {
  await createStaySignedIn({ enabled: true, loginRequiresMfa: requiresMfa }).makeLong(ctx, NOW);
}

// The nearest accepted case: the same fake writes the mark and the cookie, so their absence elsewhere says something.
async function expectControlSetsCookie(): Promise<void> {
  const { ctx, updateSession } = makeContext(updated);

  await expect(makeLong(ctx, () => Promise.resolve(false))).resolves.toBeUndefined();

  expect(updateSession).toHaveBeenCalledWith(TOKEN, expect.objectContaining({ staySignedIn: true }));
  expect(cookies.set).toHaveBeenCalledOnce();
  expect(cookies.set.mock.calls[0]?.[3]).toStrictEqual({ maxAge: SESSION_ABSOLUTE_SECONDS });
  cookies.set.mockClear();
}

describe('makeLong', () => {
  test('stay-signed-in/AC-14: the question about the role fails: no update, no cookie, no rejection, a warning without address or token', async () => {
    await expectControlSetsCookie();
    const consoles = (['log', 'info', 'warn', 'error'] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation(() => undefined),
    );
    const { ctx, updateSession, warn } = makeContext(updated);
    const requiresMfa = vi.fn(() => Promise.reject(new Error(`no database for ${EMAIL} with ${TOKEN}`)));

    await expect(makeLong(ctx, requiresMfa)).resolves.toBeUndefined();

    expect(requiresMfa).toHaveBeenCalledWith('u-1');
    expect(updateSession).not.toHaveBeenCalled();
    expect(cookies.set).not.toHaveBeenCalled();
    const logged = [warn, ...consoles].flatMap((spy) => spy.mock.calls);
    expect(logged.length).toBeGreaterThan(0);
    expect(inspect(logged, { depth: 10 })).not.toContain(EMAIL);
    expect(inspect(logged, { depth: 10 })).not.toContain(TOKEN);
  });

  test('stay-signed-in/AC-15: the login policy says true: no update and no cookie', async () => {
    await expectControlSetsCookie();
    const { ctx, updateSession } = makeContext(updated);
    const requiresMfa = vi.fn(() => Promise.resolve(true));

    await expect(makeLong(ctx, requiresMfa)).resolves.toBeUndefined();

    expect(requiresMfa).toHaveBeenCalledWith('u-1');
    expect(updateSession).not.toHaveBeenCalled();
    expect(cookies.set).not.toHaveBeenCalled();
  });

  test('stay-signed-in/AC-16: the update answers null: no cookie, and newSession stays as it was', async () => {
    await expectControlSetsCookie();
    const { ctx, context, newSession, updateSession } = makeContext(() => Promise.resolve(null));
    const before = structuredClone(newSession);

    await expect(makeLong(ctx, () => Promise.resolve(false))).resolves.toBeUndefined();

    expect(updateSession).toHaveBeenCalledOnce();
    expect(cookies.set).not.toHaveBeenCalled();
    expect(context.newSession).toBe(newSession);
    expect(context.newSession).toStrictEqual(before);
  });
});

describe('dropRejectedSession', () => {
  function guarded(staySignedIn: boolean) {
    const found = {
      session: { token: TOKEN, createdAt: new Date(NOW), sessionVersion: 0, staySignedIn },
      user: { id: 'u-1', sessionVersion: 0 },
    };
    const deleteSession = vi.fn(() => Promise.resolve());
    const context = { session: found, internalAdapter: { deleteSession }, logger: { warn: vi.fn() } };
    const ctx = unsafeCast<HookContext>(
      { path: '/get-session', request: new Request('http://localhost/api/auth/get-session'), context },
      'test: only what the guard reads on /get-session',
    );
    return { ctx, deleteSession };
  }

  test('stay-signed-in/AC-32: a session with the mark, without the third argument: refused', async () => {
    const normal = guarded(false);
    expect(await dropRejectedSession(normal.ctx, NOW)).toBe(false);
    const long = guarded(true);

    expect(await dropRejectedSession(long.ctx, NOW)).toBe(true);

    expect(long.deleteSession).toHaveBeenCalledWith(TOKEN);
  });
});

describe('the gateway and "last active"', () => {
  test('stay-signed-in/AC-13: writing updatedAt fails: the gateway still gives the session', async () => {
    const updateSession = vi.fn<(token: string, data: { updatedAt?: Date }) => Promise<unknown>>(() =>
      Promise.reject(new Error('no database')),
    );
    const response = {
      session: {
        id: 's-1',
        token: TOKEN,
        sessionStrength: 'password',
        sessionVersion: 0,
        staySignedIn: true,
        createdAt: new Date(NOW - 2 * 86_400_000),
        updatedAt: new Date(NOW - 2 * 3_600_000),
      },
      user: { id: 'u-1', name: 'Someone', email: EMAIL, sessionVersion: 0 },
    };
    const auth = unsafeCast<Auth>(
      {
        api: { getSession: () => Promise.resolve({ headers: new Headers(), response }) },
        longSessions: { enabled: true, refreshSeconds: 3600 },
        $context: Promise.resolve({ internalAdapter: { updateSession } }),
      },
      'test: only what getSession of the gateway reads',
    );
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const lookup = await authGateway(auth, () => NOW).getSession(new Headers());

    expect(lookup.session).toMatchObject({ userId: 'u-1', sessionId: 's-1', staySignedIn: true });
    const [token, written] = updateSession.mock.calls[0] ?? [];
    expect(token).toBe(TOKEN);
    expect(written?.updatedAt).toBeInstanceOf(Date);
    expect(warned).toHaveBeenCalledOnce();
  });
});
