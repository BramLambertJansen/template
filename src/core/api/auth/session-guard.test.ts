import { getSessionFromCtx } from 'better-auth/api';
import { describe, expect, test, vi } from 'vitest';
import { unsafeCast } from '../../shared/unsafe-cast.ts';
import { dropRejectedSession } from './session-guard.ts';

vi.mock('better-auth/api', async (original) => ({
  ...(await original<typeof import('better-auth/api')>()),
  getSessionFromCtx: vi.fn(),
}));

// Spec accountstatus-en-laatste-login, "A session that cannot be read": what the guard does after a null of Better Auth.
const COOKIE_NAME = '__Host-auth.session_token';
const SECRET = 'fixture-'.repeat(4);
const TOKEN = 'token-of-the-signed-cookie';
const OUTAGE = 'connection to the session store is lost';

// What Better Auth answers for a cookie: the value, false for a wrong signature, null without one.
type Cookie = string | false | null;

interface Fixture {
  readonly path?: string;
  readonly cookie?: Cookie;
  readonly lookup?: () => Promise<unknown>;
}

function fixture({ path = '/change-password', cookie = TOKEN, lookup = () => Promise.resolve(null) }: Fixture = {}) {
  vi.mocked(getSessionFromCtx).mockReset().mockResolvedValue(null);
  const findSession = vi.fn(lookup);
  const log = vi.fn<(...args: unknown[]) => void>();
  const getSignedCookie = vi.fn<(name: string, secret: string) => Promise<Cookie>>(() => Promise.resolve(cookie));
  const responseHeaders = new Headers();
  const ctx = unsafeCast<Parameters<typeof dropRejectedSession>[0]>(
    {
      path,
      headers: new Headers(),
      responseHeaders,
      getSignedCookie,
      context: {
        session: null,
        secret: SECRET,
        authCookies: { sessionToken: { name: COOKIE_NAME } },
        internalAdapter: { findSession },
        logger: { debug: log, info: log, success: log, warn: log, error: log },
      },
    },
    'Unit fixture holds the fields the guard uses after a null session',
  );
  return { ctx, findSession, getSignedCookie, log, responseHeaders };
}

const row = (expiresAt: number) => () =>
  Promise.resolve({ session: { token: TOKEN, expiresAt: new Date(expiresAt) }, user: { id: 'u1' } });

const REFUSAL = { statusCode: 500, body: { code: 'FAILED_TO_GET_SESSION' } };

function throwingLookup(): Promise<never> {
  return Promise.reject(new Error(`${OUTAGE}: ${TOKEN}`));
}

async function thrownBy(run: Promise<unknown>): Promise<unknown> {
  return run.then(
    () => expect.fail('the guard did not refuse'),
    (error: unknown) => error,
  );
}

function headerNames(error: unknown): string[] {
  const headers = typeof error === 'object' && error !== null && 'headers' in error ? error.headers : undefined;
  return [...new Headers(unsafeCast<Record<string, string> | undefined>(headers, 'headers of an APIError')).keys()];
}

describe('a null session with a validly signed cookie', () => {
  test.each([
    ['the lookup throws', throwingLookup],
    ['the lookup finds a live row', row(Date.now() + 60_000)],
    ['the lookup finds an expired row', row(Date.now() - 60_000)],
  ])('account-lifecycle/AC-22: %s: the guard throws the 500', async (_, lookup) => {
    const { ctx, findSession, getSignedCookie } = fixture({ lookup });

    await expect(dropRejectedSession(ctx, Date.now())).rejects.toMatchObject(REFUSAL);

    expect(getSignedCookie).toHaveBeenCalledWith(COOKIE_NAME, SECRET);
    expect(findSession.mock.calls).toStrictEqual([[TOKEN]]);
  });

  test('account-lifecycle/AC-22: the error drops the cookie deletion of the first read', async () => {
    const { ctx, responseHeaders } = fixture({ lookup: throwingLookup });
    vi.mocked(getSessionFromCtx).mockImplementation(() => {
      responseHeaders.append('set-cookie', `${COOKIE_NAME}=; Max-Age=0`);
      return Promise.resolve(null);
    });

    const error = await thrownBy(dropRejectedSession(ctx, Date.now()));

    expect(error).toMatchObject(REFUSAL);
    expect(headerNames(error)).toStrictEqual([]);
  });

  test('account-lifecycle/AC-22: a lookup that throws logs one line without the error or the token', async () => {
    const { ctx, log } = fixture({ lookup: throwingLookup });

    await expect(dropRejectedSession(ctx, Date.now())).rejects.toMatchObject(REFUSAL);

    expect(log).toHaveBeenCalledTimes(1);
    const [args = []] = log.mock.calls;
    // Only fixed text: an Error object would not show in JSON, so it may not be passed at all.
    expect(args.map((value) => typeof value)).toStrictEqual(['string']);
    expect(args).not.toContainEqual(expect.stringContaining(OUTAGE));
    expect(args).not.toContainEqual(expect.stringContaining(TOKEN));
  });
});

describe('no session', () => {
  test('account-lifecycle/AC-23: the lookup finds no row: false', async () => {
    const { ctx } = fixture();

    await expect(dropRejectedSession(ctx, Date.now())).resolves.toBe(false);
  });

  async function expectNoLookup(cookie: Cookie): Promise<void> {
    const { ctx, findSession } = fixture({ cookie, lookup: throwingLookup });

    await expect(dropRejectedSession(ctx, Date.now())).resolves.toBe(false);

    expect(findSession).not.toHaveBeenCalled();
  }

  test('account-lifecycle/AC-23: no cookie: false without a lookup', async () => {
    await expectNoLookup(null);
  });

  test('account-lifecycle/AC-23: a wrong signature: false without a lookup', async () => {
    await expectNoLookup(false);
  });

  test('account-lifecycle/AC-24: /get-session with a signed cookie: false without a lookup', async () => {
    const { ctx, findSession } = fixture({ path: '/get-session', lookup: throwingLookup });

    await expect(dropRejectedSession(ctx, Date.now())).resolves.toBe(false);

    expect(findSession).not.toHaveBeenCalled();
  });
});
