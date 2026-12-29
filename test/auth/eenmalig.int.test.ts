import { createHash, randomInt, randomUUID } from 'node:crypto';
import { afterAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { mailTexts } from '../../src/core/api/mail/texts.ts';
import { EMAIL_CHANGE_TTL_SECONDS } from '../../src/core/shared/limits.ts';
import {
  confirmTokenFrom,
  countMails,
  createAccountTestApp,
  json,
  PASSWORD,
  NEW_PASSWORD,
  waitForMail,
} from '../api/account-harness.ts';
import { Browser, freshTotp, required, totp, uniqueEmail } from './harness.ts';

// Spec inloggat-dichten (ADR 0075): a TOTP code and a link of the email change work once, and no JSON response of
// /api/auth/* contains a session token. Real database, Better Auth and Mailpit (`pnpm test:db`), nothing mocked.
const t = createAccountTestApp();
afterAll(async () => {
  await t.close();
});

const SUBJECT_OLD = mailTexts.confirmOld.subject;
const SUBJECT_NEW = mailTexts.verifyNew.subject;
const SESSION_COOKIE = '__Host-auth.session_token';

const totpUri = z.object({ totpURI: z.string() });

// Enroll TOTP and return the enrollment code: that code is used afterwards.
async function enrol(browser: Browser): Promise<{ uri: string; enrolCode: string }> {
  const enable = await browser.post('/api/auth/two-factor/enable', { password: PASSWORD });
  const uri = totpUri.parse(await enable.json()).totpURI;
  const enrolCode = freshTotp(uri);
  const verify = await browser.post('/api/auth/two-factor/verify-totp', { code: enrolCode });
  expect(verify.status).toBe(200);
  return { uri, enrolCode };
}

// A new browser up to the TOTP step.
async function challenge(email: string): Promise<Browser> {
  const browser = new Browser(t.app);
  const signIn = await browser.post('/api/auth/sign-in/email', { email, password: PASSWORD });
  expect(await signIn.json()).toMatchObject({ twoFactorRedirect: true });
  return browser;
}

async function sessionCount(userId: string): Promise<number> {
  const { rows } = await t.authDb.query<{ count: string }>('select count(*) from session where "userId" = $1', [
    userId,
  ]);
  return Number(rows[0]?.count ?? 0);
}

async function sessionStrength(browser: Browser): Promise<string | undefined> {
  const body = z
    .object({ session: z.object({ sessionStrength: z.string() }) })
    .nullable()
    .parse(await (await browser.get('/api/auth/get-session')).json());
  return body?.session.sessionStrength;
}

const verifyTotp = (browser: Browser, code: string) => browser.post('/api/auth/two-factor/verify-totp', { code });

describe('TOTP: a code works once', () => {
  test('inloggat-dichten/AC-1: the same code on a second sign-in attempt: 401 INVALID_CODE, no session cookie and no new session', async () => {
    const { browser, email, userId } = await t.account('admin');
    const { uri } = await enrol(browser);
    const first = await challenge(email);
    const code = freshTotp(uri);
    expect((await verifyTotp(first, code)).status).toBe(200);
    const before = await sessionCount(userId);
    const second = await challenge(email);

    const again = await verifyTotp(second, code);

    expect([again.status, await json(again)]).toMatchObject([401, { code: 'INVALID_CODE' }]);
    expect(second.cookies.has(SESSION_COOKIE)).toBe(false);
    expect(await sessionCount(userId)).toBe(before);
  });

  test('inloggat-dichten/AC-2: two attempts at the same time with the same code: exactly one gets a session', async () => {
    const { browser, email } = await t.account('admin');
    const { uri } = await enrol(browser);
    const [one, two] = await Promise.all([challenge(email), challenge(email)]);
    const code = freshTotp(uri);

    const responses = await Promise.all([verifyTotp(one, code), verifyTotp(two, code)]);

    expect(responses.map((response) => response.status).sort((a, b) => a - b)).toStrictEqual([200, 401]);
    const sessions = await Promise.all([sessionStrength(one), sessionStrength(two)]);
    expect(sessions.filter((strength) => strength === 'mfa')).toHaveLength(1);
  });

  test('inloggat-dichten/AC-3: step-up with a code already used for signing in: 401 and the session stays password', async () => {
    const { browser, email, userId } = await t.account('user');
    const { uri } = await enrol(browser);
    const other = await challenge(email);
    const code = freshTotp(uri);
    expect((await verifyTotp(other, code)).status).toBe(200);
    const token = browser.cookies.get(SESSION_COOKIE)?.split('.')[0] ?? '';
    await t.authDb.query(`update session set session_strength = 'password' where "userId" = $1 and token = $2`, [
      userId,
      token,
    ]);

    const stepUp = await verifyTotp(browser, code);

    expect(stepUp.status).toBe(401);
    const { rows } = await t.authDb.query<{ session_strength: string }>(
      'select session_strength from session where token = $1',
      [token],
    );
    expect(rows.map((row) => row.session_strength)).toStrictEqual(['password']);
  });

  test('inloggat-dichten/AC-4: after a used code the next code does work (the claim blocks only that one code)', async () => {
    const { browser, email } = await t.account('admin');
    const { uri, enrolCode } = await enrol(browser);
    const attempt = await challenge(email);

    expect((await verifyTotp(attempt, enrolCode)).status).toBe(401);
    expect((await verifyTotp(attempt, freshTotp(uri))).status).toBe(200);
    expect(await sessionStrength(attempt)).toBe('mfa');
  });
});

// AC-5: the failure counter (twoFactor.failedVerificationCount, lockout after 10), the attempt budget of one challenge (5) and
// the rate limit (3 per 10 s per IP and path on /two-factor/*) of Better Auth. By default an attempt comes from its own IP, so
// that only the test that proves the rate limit hits it.
function freshIp(): string {
  return `198.${String(randomInt(1, 255))}.${String(randomInt(1, 255))}.${String(randomInt(1, 255))}`;
}

function verifyFrom(browser: Browser, code: string, ip = freshIp()): Promise<Response> {
  return t.callWith(browser, 'POST /api/auth/two-factor/verify-totp', {
    body: { code },
    headers: { [required('CLIENT_IP_HEADER')]: ip },
  });
}

// Six digits that fall outside the server's window (±1 step of 30 s; here ±3 steps as a margin for a step change).
function wrongCodes(uri: string, count: number): string[] {
  const now = Date.now();
  const valid = new Set([-3, -2, -1, 0, 1, 2, 3].map((step) => totp(uri, now + step * 30_000)));
  return Array.from({ length: count + valid.size }, (_, index) => String(100_000 + index * 7919))
    .filter((code) => !valid.has(code))
    .slice(0, count);
}

async function failureState(userId: string): Promise<{ failed: number; locked: boolean }> {
  const { rows } = await t.authDb.query<{ failed: number | null; lockedUntil: Date | null }>(
    'select "failedVerificationCount" as failed, "lockedUntil" from "twoFactor" where "userId" = $1',
    [userId],
  );
  const row = rows[0];
  return { failed: row?.failed ?? 0, locked: (row?.lockedUntil?.getTime() ?? 0) > Date.now() };
}

const errorCode = z.object({ code: z.string() });
const outcome = async (response: Response) => [response.status, errorCode.parse(await json(response))];

describe('TOTP: wrong codes and the limits of Better Auth', () => {
  test('inloggat-dichten/AC-5: a series of different wrong codes counts per code and leads to the lockout after ten', async () => {
    const { browser, email, userId } = await t.account('admin');
    const { uri } = await enrol(browser);
    const wrong = wrongCodes(uri, 10);
    // Five attempts per challenge: the ten failures span two sign-in attempts.
    const [first, second] = [await challenge(email), await challenge(email)];

    for (const [index, code] of wrong.entries()) {
      const response = await verifyFrom(index < 5 ? first : second, code);
      expect([index, response.status, await failureState(userId)]).toMatchObject([index, 401, { failed: index + 1 }]);
    }

    expect(await failureState(userId)).toStrictEqual({ failed: 10, locked: true });
    const locked = await challenge(email);
    const correct = await verifyFrom(locked, freshTotp(uri));
    expect(correct.status).toBe(429);
    expect(await sessionStrength(locked)).toBeUndefined();
  });

  test('inloggat-dichten/AC-5: the same wrong code again does not count for the counter and the attempt budget, but does for the rate limit', async () => {
    const { browser, email, userId } = await t.account('admin');
    const { uri } = await enrol(browser);
    const [repeated, ...others] = wrongCodes(uri, 6);
    const attempt = await challenge(email);
    const ip = freshIp();

    const same = [];
    for (let times = 0; times < 3; times += 1) same.push(await verifyFrom(attempt, repeated ?? '', ip));

    expect(await Promise.all(same.map(outcome))).toStrictEqual(Array(3).fill([401, { code: 'INVALID_CODE' }]));
    expect(await failureState(userId)).toStrictEqual({ failed: 1, locked: false });
    // The fourth attempt from this IP within 10 s hits the rate limit: so the repeated code did count for the rate limit.
    expect((await verifyFrom(attempt, repeated ?? '', ip)).status).toBe(429);
    // The budget of five attempts was used only once for the repeated code: four different codes still fit in it.
    for (const code of others.slice(0, 4)) expect((await verifyFrom(attempt, code)).status).toBe(401);
    expect(await failureState(userId)).toStrictEqual({ failed: 5, locked: false });
    // The budget is now really spent: the sixth different code is no longer checked and does not count as a failure.
    expect((await verifyFrom(attempt, others[4] ?? '')).status).toBe(400);
    expect(await failureState(userId)).toStrictEqual({ failed: 5, locked: false });
  });
});

async function requestChange(browser: Browser, newEmail: string): Promise<Response> {
  return t.call(browser, 'POST /api/auth/change-email', { newEmail });
}

async function confirm(browser: Browser, token: string): Promise<Response> {
  return t.call(browser, 'POST /api/me/email/confirm', { token });
}

// Link 1 of a new email change, with the account and the new address.
async function firstLink() {
  const account = await t.account('user');
  const fresh = uniqueEmail('new');
  expect((await requestChange(account.browser, fresh)).status).toBe(200);
  const token = confirmTokenFrom((await waitForMail(account.email, SUBJECT_OLD)).text);
  return { ...account, nieuw: fresh, token };
}

// Is this link (of this user) claimed? Read as app_migrator (member of app_definer, the only role with a policy). The
// key follows the spec (email-link: + sha256 of actor:header.payload), computed apart from the code. Without the table (before
// the build) there is no claim.
async function claimed(userId: string, token: string): Promise<boolean> {
  const signed = token.slice(0, token.lastIndexOf('.'));
  const key = `email-link:${createHash('sha256').update(`${userId}:${signed}`, 'utf8').digest('hex')}`;
  const table = await t.migrator.query<{ exists: boolean }>(
    "select to_regclass('app.one_time_use') is not null as exists",
  );
  if (table.rows[0]?.exists !== true) return false;
  const { rowCount } = await t.migrator.query('select 1 from app.one_time_use where key = $1', [key]);
  return rowCount === 1;
}

const BASE64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

// The same signature in another spelling: the last two bits of the 43rd character do not count.
function otherSpelling(token: string): string {
  const last = token.at(-1) ?? 'A';
  return `${token.slice(0, -1)}${BASE64URL.charAt(BASE64URL.indexOf(last) ^ 1)}`;
}

// The same token with another payload (and so an invalid signature, which is never checked).
function withPayload(token: string, change: (payload: Record<string, unknown>) => Record<string, unknown>): string {
  const [header = '', payload = '', signature = ''] = token.split('.');
  const parsed = z
    .record(z.string(), z.unknown())
    .parse(JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')));
  return [header, Buffer.from(JSON.stringify(change(parsed)), 'utf8').toString('base64url'), signature].join('.');
}

describe('email link: a link works once', () => {
  test('inloggat-dichten/AC-6: the same link in another spelling of the signature: 409 EMAIL_LINK_INVALID and one mail 2', async () => {
    const { browser, nieuw: fresh, token } = await firstLink();
    expect(otherSpelling(token)).not.toBe(token);
    expect((await confirm(browser, token)).status).toBe(200);

    const again = await confirm(browser, otherSpelling(token));

    expect([again.status, await json(again)]).toMatchObject([409, { code: 'EMAIL_LINK_INVALID' }]);
    expect(await countMails(fresh, SUBJECT_NEW)).toBe(1);
  });

  test('inloggat-dichten/AC-7: two confirmations at the same time: one { step: old }, the other 409, and one mail 2', async () => {
    const { browser, nieuw: fresh, token } = await firstLink();

    const responses = await Promise.all([confirm(browser, token), confirm(browser, token)]);
    const bodies = await Promise.all(responses.map(json));

    expect(responses.map((response) => response.status).sort((a, b) => a - b)).toStrictEqual([200, 409]);
    expect(bodies).toContainEqual({ step: 'old' });
    expect(bodies).toContainEqual(expect.objectContaining({ code: 'EMAIL_LINK_INVALID' }));
    expect(await countMails(fresh, SUBJECT_NEW)).toBe(1);
  });

  test('inloggat-dichten/AC-12: the link of A in the session of B: 409 for B, and afterwards it still works for A', async () => {
    const { browser, userId, nieuw: fresh, token } = await firstLink();
    const intruder = await t.account('user');

    const theirs = await confirm(intruder.browser, token);

    expect([theirs.status, await json(theirs)]).toMatchObject([409, { code: 'EMAIL_LINK_INVALID' }]);
    expect(await claimed(userId, token)).toBe(false);
    expect(await claimed(intruder.userId, token)).toBe(false);
    const mine = await confirm(browser, token);
    expect([mine.status, await json(mine)]).toStrictEqual([200, { step: 'old' }]);
    await waitForMail(fresh, SUBJECT_NEW);
  });

  // Each row changes one condition of the real link; then the real link itself (the base) proves that it does work.
  test('inloggat-dichten/AC-13: a token without a valid exp: 409 EMAIL_LINK_INVALID and no claim; the real link works afterwards', async () => {
    const { browser, userId, token } = await firstLink();
    const now = Math.floor(Date.now() / 1000);
    const rows: readonly [string, (payload: Record<string, unknown>) => Record<string, unknown>][] = [
      ['without exp', (payload) => ({ ...payload, exp: undefined })],
      ['exp in the past', (payload) => ({ ...payload, exp: now - 1 })],
      ['exp beyond the validity', (payload) => ({ ...payload, exp: now + EMAIL_CHANGE_TTL_SECONDS + 60 })],
      ['exp not an integer', (payload) => ({ ...payload, exp: 'tomorrow' })],
    ];

    for (const [name, change] of rows) {
      const forged = withPayload(token, change);
      const response = await confirm(browser, forged);
      expect([name, response.status, await json(response)]).toMatchObject([name, 409, { code: 'EMAIL_LINK_INVALID' }]);
      expect([name, await claimed(userId, forged)]).toStrictEqual([name, false]);
    }
    const real = await confirm(browser, token);
    expect([real.status, await json(real)]).toStrictEqual([200, { step: 'old' }]);
  });

  test('inloggat-dichten/AC-15: a truncated link: 409 without a claim, afterwards the full link works', async () => {
    const { browser, userId, nieuw: fresh, token } = await firstLink();

    const truncated = await confirm(browser, token.slice(0, -1));

    expect([truncated.status, await json(truncated)]).toMatchObject([409, { code: 'EMAIL_LINK_INVALID' }]);
    expect(await claimed(userId, token)).toBe(false);
    const full = await confirm(browser, token);
    expect([full.status, await json(full)]).toStrictEqual([200, { step: 'old' }]);
    expect(await claimed(userId, token)).toBe(true);
    await waitForMail(fresh, SUBJECT_NEW);
  });

  test('the upper bound of app.claim_one_time_use is EMAIL_CHANGE_TTL_SECONDS, and auth_service may call the function', async () => {
    const key = `int-test:${randomUUID()}`;
    const claim = (ttl: number) =>
      t.authDb.query<{ claimed: boolean }>('select app.claim_one_time_use($1, $2) as claimed', [key, ttl]);

    expect((await claim(EMAIL_CHANGE_TTL_SECONDS)).rows[0]?.claimed).toBe(true);
    await expect(claim(EMAIL_CHANGE_TTL_SECONDS + 1)).rejects.toMatchObject({ code: '22023' });
  });
});

// Every property `token`, at any depth.
function hasToken(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(hasToken);
  if (typeof value !== 'object' || value === null) return false;
  return Object.entries(value).some(([key, inner]) => key === 'token' || hasToken(inner));
}

async function body(response: Response): Promise<unknown> {
  return JSON.parse(await response.text());
}

describe('inloggat-dichten/AC-8: no session token in JSON of /api/auth/*', () => {
  test('signing in without TOTP, get-session and change-password: no token, and the cookie works', async () => {
    const { email } = await t.account('user');
    const browser = new Browser(t.app);

    const signIn = await browser.post('/api/auth/sign-in/email', { email, password: PASSWORD });
    const session = await browser.get('/api/auth/get-session');
    const sessionBody = await body(session);
    const change = await browser.post('/api/auth/change-password', {
      currentPassword: PASSWORD,
      newPassword: NEW_PASSWORD,
      revokeOtherSessions: true,
    });

    expect([signIn.status, session.status, change.status]).toStrictEqual([200, 200, 200]);
    expect(z.object({ session: z.object({ userId: z.string() }) }).safeParse(sessionBody).success).toBe(true);
    expect([hasToken(await body(signIn)), hasToken(sessionBody), hasToken(await body(change))]).toStrictEqual([
      false,
      false,
      false,
    ]);
    expect((await browser.get('/api/me')).status).toBe(200);
  });

  test('signing in with TOTP: no token in either step, and the cookie works', async () => {
    const { browser: first, email } = await t.account('admin');
    const { uri } = await enrol(first);
    const browser = new Browser(t.app);

    const signIn = await browser.post('/api/auth/sign-in/email', { email, password: PASSWORD });
    const verify = await verifyTotp(browser, freshTotp(uri));

    expect([signIn.status, verify.status]).toStrictEqual([200, 200]);
    expect([hasToken(await body(signIn)), hasToken(await body(verify))]).toStrictEqual([false, false]);
    expect((await browser.get('/api/me')).status).toBe(200);
  });
});
