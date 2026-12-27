import { expect, vi } from 'vitest';
import { z } from 'zod';
import { createAccountTestApp, PASSWORD } from '../api/account-harness.ts';
import { expectAbsent } from '../support/absence.ts';
import { Browser, freshTotp } from './harness.ts';

// Shared setup of the session-read-failure tests (spec accountstatus-en-laatste-login, "A session that cannot be read").
// Real app, Better Auth, database and Mailpit; only the failure is made: findSession of the internalAdapter throws for
// the chosen calls of a block, then reads again.
export const SESSION_COOKIE = '__Host-auth.session_token';

const enableBody = z.object({ totpURI: z.string(), backupCodes: z.array(z.string()) });

// Which reads fail; the calls of a block are numbered from 1.
export const FIRST = (call: number): boolean => call === 1;
export const EVERY = (): boolean => true;

export async function expectUnreadable(response: Response): Promise<void> {
  const text = await response.text();
  expect([response.status, text]).toStrictEqual([500, expect.stringContaining('"FAILED_TO_GET_SESSION"')]);
  expectAbsent(text, /totpURI|backupCodes/, { recognizes: ['totpURI', 'backupCodes'] });
  expect(response.headers.getSetCookie().filter((line) => line.startsWith(`${SESSION_COOKIE}=`))).toStrictEqual([]);
}

export async function outcome(response: Response): Promise<[number, unknown]> {
  return [response.status, await response.json()];
}

export function createSessionReadTestApp() {
  const t = createAccountTestApp();

  async function withFailingReads<T>(fails: (call: number) => boolean, run: () => Promise<T>) {
    const { internalAdapter } = await t.auth.$context;
    const read = internalAdapter.findSession.bind(internalAdapter);
    let calls = 0;
    let failed = 0;
    const spy = vi.spyOn(internalAdapter, 'findSession').mockImplementation(async (token) => {
      calls += 1;
      if (!fails(calls)) return read(token);
      failed += 1;
      throw new Error('the session store is away');
    });
    try {
      const result = await run();
      return { result, failed };
    } finally {
      spy.mockRestore();
    }
  }

  // A browser with the same cookies (and its own IP, for the rate limit per path).
  function copyOf(browser: Browser): Browser {
    const copy = new Browser(t.app);
    for (const [name, value] of browser.cookies) copy.cookies.set(name, value);
    return copy;
  }

  async function rows(query: string, userId: string): Promise<unknown[]> {
    const result = await t.authDb.query<Record<string, unknown>>(query, [userId]);
    return result.rows;
  }

  const userRows = (userId: string) => rows('select email, "twoFactorEnabled" from "user" where id = $1', userId);
  const passwordRows = (userId: string) => rows('select password from account where "userId" = $1', userId);
  const factorRows = (userId: string) => rows('select * from "twoFactor" where "userId" = $1', userId);
  const sessionRows = (userId: string) => rows('select * from session where "userId" = $1 order by id', userId);

  async function stateOf(userId: string) {
    return {
      user: await userRows(userId),
      password: await passwordRows(userId),
      factor: await factorRows(userId),
      sessions: await sessionRows(userId),
    };
  }

  async function block(userId: string): Promise<void> {
    await t.migrator.query('update better_auth."user" set blocked_at = now() where id = $1', [userId]);
  }

  // Starts enrolment; TOTP stays off until a code confirms it.
  async function startEnrolment(browser: Browser) {
    const response = await browser.post('/api/auth/two-factor/enable', { password: PASSWORD });
    const { totpURI, backupCodes } = enableBody.parse(await response.json());
    const [backupCode = ''] = backupCodes;
    return { uri: totpURI, backupCode };
  }

  // TOTP on and confirmed: the browser then has an mfa session.
  async function enrol(browser: Browser) {
    const factor = await startEnrolment(browser);
    const verify = await browser.post('/api/auth/two-factor/verify-totp', { code: freshTotp(factor.uri) });
    expect(verify.status).toBe(200);
    return factor;
  }

  // A new browser up to the second step: password correct, no session yet.
  async function challenge(email: string): Promise<Browser> {
    const browser = new Browser(t.app);
    const signIn = await browser.post('/api/auth/sign-in/email', { email, password: PASSWORD });
    expect(await signIn.json()).toMatchObject({ twoFactorRedirect: true });
    return browser;
  }

  async function deleteSession(token: string): Promise<void> {
    await t.authDb.query('delete from session where token = $1', [token]);
  }

  async function expireSession(token: string): Promise<void> {
    await t.authDb.query(`update session set "expiresAt" = now() - interval '1 minute' where token = $1`, [token]);
  }

  return {
    ...t,
    deleteSession,
    expireSession,
    withFailingReads,
    copyOf,
    userRows,
    factorRows,
    sessionRows,
    stateOf,
    block,
    startEnrolment,
    enrol,
    challenge,
  };
}
