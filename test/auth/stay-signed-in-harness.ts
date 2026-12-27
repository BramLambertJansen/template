import { z } from 'zod';
import { createLoginPolicy } from '../../src/core/api/account/login-policy.ts';
import { createPool, createWithUser } from '../../src/core/api/db/testing.ts';
import { SESSION_ABSOLUTE_SECONDS, SESSION_IDLE_SECONDS } from '../../src/core/shared/limits.ts';
import { roles } from '../../src/shared/roles.ts';
import { createAccountTestApp, PASSWORD } from '../api/account-harness.ts';
import { Browser, required, type TestAppOptions } from './harness.ts';

// Setup for the integration tests of spec stay-signed-in: real database and Better Auth (`pnpm test:db`).
export const IDLE = SESSION_IDLE_SECONDS;
export const ABSOLUTE = SESSION_ABSOLUTE_SECONDS;
export const SESSION_COOKIE = '__Host-auth.session_token';

export interface SessionRow {
  readonly id: string;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly expiresAt: Date;
  readonly marked: boolean;
}

const tokenOf = (browser: Browser): string =>
  decodeURIComponent(browser.cookies.get(SESSION_COOKIE) ?? '').split('.')[0] ?? '';

const meBody = z.looseObject({ staySignedIn: z.boolean().optional(), code: z.string().optional() });

export async function me(browser: Browser) {
  const response = await browser.get('/api/me');
  return { status: response.status, body: meBody.parse(await response.json()) };
}

// The last session cookie line of an answer: the one the browser keeps.
export function lastSessionCookie(response: Response): string {
  return response.headers.getSetCookie().findLast((line) => line.startsWith(`${SESSION_COOKIE}=`)) ?? '';
}

export function maxAge(line: string): number {
  return Number(/;\s*max-age=(\d+)/i.exec(line)?.[1] ?? Number.NaN);
}

export const secondsBetween = (later: Date, earlier: Date | number) =>
  (later.getTime() - (typeof earlier === 'number' ? earlier : earlier.getTime())) / 1000;

export function createStayApp(options: TestAppOptions = {}) {
  const t = createAccountTestApp({ staySignedIn: true, ...options });

  // The row of the session this browser holds; undefined when it is gone.
  async function findRow(browserOrToken: Browser | string): Promise<SessionRow | undefined> {
    const token = typeof browserOrToken === 'string' ? browserOrToken : tokenOf(browserOrToken);
    const { rows } = await t.authDb.query<SessionRow>(
      'select id, "createdAt", "updatedAt", "expiresAt", kit_stay_signed_in as marked from session where token = $1',
      [token],
    );
    return rows[0];
  }

  async function row(browser: Browser): Promise<SessionRow> {
    const found = await findRow(browser);
    if (found === undefined) throw new Error('test session missing');
    return found;
  }

  // Everything this session holds moves back in time.
  async function shift(browser: Browser, seconds: number): Promise<void> {
    await t.authDb.query(
      `update session set "createdAt" = "createdAt" - make_interval(secs => $2),
         "updatedAt" = "updatedAt" - make_interval(secs => $2),
         "expiresAt" = "expiresAt" - make_interval(secs => $2) where token = $1`,
      [tokenOf(browser), seconds],
    );
  }

  // The session as the server writes a long one.
  async function markLong(browser: Browser): Promise<void> {
    const result = await t.authDb.query(
      `update session set kit_stay_signed_in = true, "expiresAt" = "createdAt" + make_interval(secs => $2)
         where token = $1`,
      [tokenOf(browser), ABSOLUTE],
    );
    if (result.rowCount !== 1) throw new Error('markLong: no session');
  }

  // A new browser that sends the password, with extra fields in the body.
  async function passwordStep(email: string, extra: Record<string, unknown> = {}) {
    const browser = new Browser(t.app);
    const response = await browser.post('/api/auth/sign-in/email', { email, password: PASSWORD, ...extra });
    if (response.status !== 200) throw new Error(`sign-in failed: ${String(response.status)}`);
    return { browser, response };
  }

  async function markedSessions(userId: string): Promise<number> {
    const { rows } = await t.authDb.query<{ n: number }>(
      'select count(*)::int as n from session where "userId" = $1 and kit_stay_signed_in',
      [userId],
    );
    return rows[0]?.n ?? Number.NaN;
  }

  return { ...t, findRow, row, shift, markLong, passwordStep, markedSessions };
}

// The real login policy on its own pool, for a test that wraps it (option loginRequiresMfa).
export function realLoginPolicy() {
  const pool = createPool(required('DATABASE_URL'));
  return { ask: createLoginPolicy(roles, createWithUser(pool)), close: () => pool.end() };
}
