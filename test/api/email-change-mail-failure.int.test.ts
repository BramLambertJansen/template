import { afterAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { SESSION_IDLE_SECONDS, SESSION_REFRESH_SECONDS } from '../../src/core/shared/limits.ts';
import { type Browser, createTestApp, uniqueEmail } from '../auth/harness.ts';
import {
  confirmTokenFrom,
  countMails,
  createAccountTestApp,
  json,
  mailCountNow,
  mailsTo,
  waitForMail,
} from './account-harness.ts';
import { openAccessSteps, SESSION_COOKIE } from './end-open-access-harness.ts';

// Spec eigen-account, "When a mail of the email change cannot be sent" (AC-33 to AC-36): two apps on the same database
// and secret, one with a working mail server and one whose mail server cannot be reached (a closed port). Real database,
// Better Auth and Mailpit (`pnpm test:db`). Failed requests count for the rate limit too (3 per 10 s per IP and path on
// /change-email): no browser here sends more than two of them.
const t = createAccountTestApp();
const unreachable = createTestApp({ smtpUrl: 'smtp://127.0.0.1:1' });
const s = openAccessSteps(t);
afterAll(async () => {
  await Promise.all([t.close(), unreachable.pool.end(), unreachable.auth.closePool()]);
});

const SUBJECT_OLD = 'Bevestig de wijziging van je e-mailadres';
const SUBJECT_NEW = 'Bevestig je nieuwe e-mailadres';

// Exactly these two keys.
const internalError = z.strictObject({ code: z.literal('INTERNAL_ERROR'), requestId: z.string().min(1) });

const requestChange = (browser: Browser, newEmail: string, app = t.app) =>
  t.callWith(browser, 'POST /api/auth/change-email', { app, body: { newEmail } });

const confirm = (browser: Browser, token: string, app = t.app) =>
  t.callWith(browser, 'POST /api/me/email/bevestigen', { app, body: { token } });

// A signed-in user with sessions in browsers A and B.
async function twoBrowsers() {
  const account = await t.account('user');
  return { ...account, a: account.browser, b: await t.signIn(account.email) };
}

async function expectBothWork(a: Browser, b: Browser): Promise<void> {
  expect((await a.get('/api/me')).status).toBe(200);
  expect((await b.get('/api/me')).status).toBe(200);
}

async function answerOf(response: Response) {
  const body = z.record(z.string(), z.unknown()).parse(await json(response));
  return {
    status: response.status,
    keys: Object.keys(body).toSorted(),
    code: body['code'],
    setCookie: response.headers.getSetCookie(),
  };
}

// Makes exactly the session of this browser due for its refresh (as AC-26); returns the check that the server really
// refreshed it, without which the request proves nothing about a due session.
async function makeDue(browser: Browser): Promise<() => Promise<void>> {
  const [token = ''] = decodeURIComponent(browser.cookies.get(SESSION_COOKIE) ?? '').split('.');
  const updatedAt = async () => {
    const { rows } = await t.authDb.query<{ updatedAt: Date }>('select "updatedAt" from session where token = $1', [
      token,
    ]);
    expect(rows).toHaveLength(1);
    return rows[0]?.updatedAt.getTime() ?? Number.NaN;
  };
  await t.authDb.query(
    `update session set "updatedAt" = now() - make_interval(secs => $2), "expiresAt" = now() + make_interval(secs => $3)
       where token = $1`,
    [token, SESSION_REFRESH_SECONDS + 60, SESSION_IDLE_SECONDS - SESSION_REFRESH_SECONDS - 60],
  );
  const before = await updatedAt();
  return async () => {
    expect(await updatedAt()).toBeGreaterThan(before);
  };
}

// Request a change on the working app and return the token of step 1.
async function firstLink(browser: Browser, oldEmail: string, newEmail: string): Promise<string> {
  expect((await requestChange(browser, newEmail)).status).toBe(200);
  return confirmTokenFrom((await waitForMail(oldEmail, SUBJECT_OLD)).text);
}

// The token of a step-1 mail other than `used`; the old mail stays in Mailpit next to the new one.
async function otherLink(oldEmail: string, used: string): Promise<string> {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const found = (await mailsTo(oldEmail))
      .filter((mail) => mail.subject === SUBJECT_OLD)
      .map((mail) => confirmTokenFrom(mail.text))
      .find((token) => token !== used);
    if (found !== undefined) return found;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`no second confirmation link to ${oldEmail}`);
}

describe('requesting an email change while the mail server cannot be reached', () => {
  test('eigen-account/AC-33: 500 INTERNAL_ERROR, nothing changed, and the same request succeeds once mail works', async () => {
    const { a, b, email, userId } = await twoBrowsers();
    const newEmail = uniqueEmail('new');
    const before = await s.userRow(userId);

    const failed = await requestChange(a, newEmail, unreachable.app);

    expect(failed.status).toBe(500);
    expect(internalError.safeParse(await json(failed)).success).toBe(true);
    const after = await s.userRow(userId);
    expect([after.email, after.session_version]).toStrictEqual([email, before.session_version]);
    await expectBothWork(a, b);
    expect(await mailCountNow(email, SUBJECT_OLD)).toBe(0);

    const retried = await requestChange(a, newEmail);

    expect(retried.status).toBe(200);
    await waitForMail(email, SUBJECT_OLD);
    expect(await mailCountNow(newEmail)).toBe(0);
  });

  test('eigen-account/AC-34: a free and a taken address get the same 500 without Set-Cookie, also on a due session', async () => {
    const { browser, email } = await t.account('user');
    const other = await t.account('user');
    const expected = { status: 500, keys: ['code', 'requestId'], code: 'INTERNAL_ERROR', setCookie: [] };

    const free = await answerOf(await requestChange(browser, uniqueEmail('free'), unreachable.app));
    const taken = await answerOf(await requestChange(browser, other.email, unreachable.app));

    expect(free).toStrictEqual(expected);
    expect(taken).toStrictEqual(expected);
    expect((await browser.get('/api/me')).status).toBe(200);

    // A browser of its own: its two failed requests have their own rate limit count.
    const due = await t.signIn(email);
    for (const newEmail of [uniqueEmail('free'), other.email]) {
      const expectRefreshed = await makeDue(due);

      expect(await answerOf(await requestChange(due, newEmail, unreachable.app))).toStrictEqual(expected);
      await expectRefreshed();
    }
    expect((await due.get('/api/me')).status).toBe(200);
  });
});

describe('confirming step 1 while the mail server cannot be reached', () => {
  test('eigen-account/AC-35: 500 INTERNAL_ERROR, not EMAIL_LINK_INVALID, and nothing changed', async () => {
    const { a, b, email, userId } = await twoBrowsers();
    const token = await firstLink(a, email, uniqueEmail('new'));
    const before = await s.userRow(userId);

    const failed = await confirm(a, token, unreachable.app);

    expect(failed.status).toBe(500);
    expect(internalError.safeParse(await json(failed)).success).toBe(true);
    const after = await s.userRow(userId);
    expect([after.email, after.session_version]).toStrictEqual([email, before.session_version]);
    await expectBothWork(a, b);
  });

  test('eigen-account/AC-36: the failed link is used up; requesting the same change again changes the address', async () => {
    const { browser, email, userId } = await t.account('user');
    const newEmail = uniqueEmail('new');
    const used = await firstLink(browser, email, newEmail);
    expect((await confirm(browser, used, unreachable.app)).status).toBe(500);

    const again = await confirm(browser, used);

    expect(await json(again)).toMatchObject({ code: 'EMAIL_LINK_INVALID' });
    expect(await countMails(newEmail)).toBe(0);

    // A link holds its time in whole seconds: in the same second the request would give the same, used link.
    await new Promise((resolve) => setTimeout(resolve, 1050 - (Date.now() % 1000)));
    expect((await requestChange(browser, newEmail)).status).toBe(200);

    const first = await confirm(browser, await otherLink(email, used));

    expect([first.status, await json(first)]).toStrictEqual([200, { stap: 'oud' }]);
    const second = await confirm(browser, confirmTokenFrom((await waitForMail(newEmail, SUBJECT_NEW)).text));
    expect([second.status, await json(second)]).toStrictEqual([200, { stap: 'nieuw' }]);
    expect((await s.userRow(userId)).email).toBe(newEmail);
  });
});
