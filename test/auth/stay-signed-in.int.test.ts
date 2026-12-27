import { afterAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { sessionRefreshSeconds } from '../../src/core/shared/limits.ts';
import { PASSWORD } from '../api/account-harness.ts';
import { Browser, freshTotp } from './harness.ts';
import {
  ABSOLUTE,
  createStayApp,
  IDLE,
  lastSessionCookie,
  maxAge,
  me,
  secondsBetween,
} from './stay-signed-in-harness.ts';

// Spec stay-signed-in, "Setting the mark": the real database and Better Auth (`pnpm test:db`).
const t = createStayApp();
afterAll(async () => {
  await t.close();
});

const CHOICE = { staySignedIn: true };

async function expectLong(browser: Browser, response: Response): Promise<void> {
  const session = await t.row(browser);
  expect(session.marked).toBe(true);
  expect(Math.abs(secondsBetween(session.expiresAt, session.createdAt) - ABSOLUTE)).toBeLessThanOrEqual(1);
  expect(maxAge(lastSessionCookie(response))).toBeGreaterThanOrEqual(604_790);
  expect(maxAge(lastSessionCookie(response))).toBeLessThanOrEqual(604_800);
  expect(await me(browser)).toMatchObject({ status: 200, body: { staySignedIn: true } });
}

async function expectNormal(browser: Browser): Promise<void> {
  const session = await t.row(browser);
  expect(session.marked).toBe(false);
  expect(secondsBetween(session.expiresAt, Date.now())).toBeGreaterThan(IDLE - 15);
  expect(secondsBetween(session.expiresAt, Date.now())).toBeLessThanOrEqual(IDLE + 5);
  expect(await me(browser)).toMatchObject({ status: 200, body: { staySignedIn: false } });
}

// An ordinary user with two-step verification.
async function totpUser() {
  const account = await t.account('user');
  const enable = await account.browser.post('/api/auth/two-factor/enable', { password: PASSWORD });
  const { totpURI, backupCodes } = z
    .object({ totpURI: z.string(), backupCodes: z.array(z.string()) })
    .parse(await enable.json());
  const verify = await account.browser.post('/api/auth/two-factor/verify-totp', { code: freshTotp(totpURI) });
  expect(verify.status).toBe(200);
  return { ...account, uri: totpURI, codes: backupCodes };
}

const sendTotp = (browser: Browser, uri: string, extra: Record<string, unknown> = {}) =>
  browser.post('/api/auth/two-factor/verify-totp', { code: freshTotp(uri), ...extra });

describe('signing in with the choice', () => {
  test('stay-signed-in/AC-1: with staySignedIn: true the session ends 7 days after createdAt, the cookie too, and /me says true', async () => {
    const { email } = await t.account('user');

    const { browser, response } = await t.passwordStep(email, CHOICE);

    await expectLong(browser, response);
  });

  test.each([
    ['without the field', {}],
    ['with false', { staySignedIn: false }],
    ['with "true"', { staySignedIn: 'true' }],
    ['with 1', { staySignedIn: 1 }],
    ['with null', { staySignedIn: null }],
  ])('stay-signed-in/AC-2: a sign-in %s gives a normal session', async (_, extra) => {
    const { email } = await t.account('user');

    const { browser, response } = await t.passwordStep(email, extra);

    expect(maxAge(lastSessionCookie(response))).toBe(IDLE);
    await expectNormal(browser);
  });

  test('stay-signed-in/AC-3: a long session without a request for I + 1 hour: /me gives 200', async () => {
    const { email } = await t.account('user');
    const { browser } = await t.passwordStep(email, CHOICE);
    await t.shift(browser, IDLE + 3600);

    expect((await me(browser)).status).toBe(200);
  });

  test('stay-signed-in/AC-4: usable 1 hour before the 7 days, 401 after them, also with the expiresAt of that extension', async () => {
    const { email } = await t.account('user');
    const { browser } = await t.passwordStep(email, CHOICE);
    await t.shift(browser, ABSOLUTE - 3600);
    const before = await t.row(browser);

    expect((await me(browser)).status).toBe(200);

    const extended = await t.row(browser);
    expect(extended.createdAt).toStrictEqual(before.createdAt);
    // The extension moved the end past the 7 days: only createdAt refuses from here on.
    expect(secondsBetween(extended.expiresAt, Date.now())).toBeGreaterThan(IDLE - 60);
    await t.authDb.query(`update session set "createdAt" = now() - interval '7 days 1 minute' where id = $1`, [
      extended.id,
    ]);
    expect(await me(browser)).toMatchObject({ status: 401, body: { code: 'UNAUTHENTICATED' } });
  });

  test('stay-signed-in/AC-5: a second browser without the choice gets a normal session, and the first stays long', async () => {
    const { email } = await t.account('user');
    const first = await t.passwordStep(email, CHOICE);

    const second = await t.passwordStep(email);

    await expectNormal(second.browser);
    await expectLong(first.browser, first.response);
  });

  test('stay-signed-in/AC-6: two-step verification with the choice on the TOTP code gives a long session', async () => {
    const { email, uri } = await totpUser();
    const { browser } = await t.passwordStep(email);

    const response = await sendTotp(browser, uri, CHOICE);

    expect(response.status).toBe(200);
    await expectLong(browser, response);
  });

  test('stay-signed-in/AC-7: with the choice on a recovery code the session is long', async () => {
    const { email, codes } = await totpUser();
    const { browser } = await t.passwordStep(email);

    const response = await browser.post('/api/auth/two-factor/verify-backup-code', { code: codes[0], ...CHOICE });

    expect(response.status).toBe(200);
    await expectLong(browser, response);
  });

  test('stay-signed-in/AC-8: the choice with the password only: no mark after that step, and the completed session is normal', async () => {
    const { email, userId, uri } = await totpUser();
    const { browser } = await t.passwordStep(email, CHOICE);
    expect(await t.markedSessions(userId)).toBe(0);

    expect((await sendTotp(browser, uri)).status).toBe(200);

    await expectNormal(browser);
    expect(await t.markedSessions(userId)).toBe(0);
  });

  test('stay-signed-in/AC-9: rememberMe: false with the choice in one request: no mark and an end within 24 hours', async () => {
    const { email } = await t.account('user');
    // Control: without rememberMe: false the same request gives a long session.
    const control = await t.passwordStep(email, CHOICE);
    expect((await t.row(control.browser)).marked).toBe(true);

    const { browser } = await t.passwordStep(email, { rememberMe: false, ...CHOICE });

    const session = await t.row(browser);
    expect(session.marked).toBe(false);
    expect(secondsBetween(session.expiresAt, session.createdAt)).toBeLessThanOrEqual(86_401);
    expect(await me(browser)).toMatchObject({ status: 200, body: { staySignedIn: false } });
  });

  test('stay-signed-in/AC-10: rememberMe: false with the password and the choice with the code: long, and dont_remember is cleared', async () => {
    const { email, uri } = await totpUser();
    const { browser } = await t.passwordStep(email, { rememberMe: false });

    const response = await sendTotp(browser, uri, CHOICE);

    expect(response.status).toBe(200);
    await expectLong(browser, response);
    const cleared = response.headers.getSetCookie().filter((line) => line.startsWith('__Host-auth.dont_remember='));
    expect(cleared.at(-1)).toMatch(/max-age=0/i);
  });

  test('stay-signed-in/AC-11: turning two-step verification on with staySignedIn: true gives a normal session', async () => {
    const { browser } = await t.account('user');
    const enable = await browser.post('/api/auth/two-factor/enable', { password: PASSWORD });
    const { totpURI } = z.object({ totpURI: z.string() }).parse(await enable.json());

    expect((await sendTotp(browser, totpURI, CHOICE)).status).toBe(200);

    await expectNormal(browser);
  });

  test('stay-signed-in/AC-12: a long session not updated for more than R shows lastActiveAt now after /me, with the same expiresAt', async () => {
    const { browser } = await t.account('user');
    await t.markLong(browser);
    await t.authDb.query(`update session set "updatedAt" = now() - make_interval(secs => $2) where id = $1`, [
      (await t.row(browser)).id,
      sessionRefreshSeconds(IDLE) + 600,
    ]);
    const before = await t.row(browser);

    expect((await me(browser)).status).toBe(200);
    // Read here: the list of sessions below is a request of this session too.
    expect(secondsBetween((await t.row(browser)).updatedAt, before.updatedAt)).toBeGreaterThan(600);

    const response = await t.call(browser, 'GET /api/me/sessions');
    const { items } = z
      .object({ items: z.array(z.looseObject({ current: z.boolean(), lastActiveAt: z.string() })) })
      .parse(await response.json());
    const current = items.find((item) => item.current);
    expect(Math.abs(secondsBetween(new Date(current?.lastActiveAt ?? 0), Date.now()))).toBeLessThan(30);
    expect((await t.row(browser)).expiresAt).toStrictEqual(before.expiresAt);
  });
});
