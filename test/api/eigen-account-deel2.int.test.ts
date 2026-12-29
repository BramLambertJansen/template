import { mailTexts } from '../../src/core/api/mail/texts.ts';
import { afterAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { inviteUser } from '../../src/core/api/auth/index.ts';
import { APP_ORIGIN, Browser, uniqueEmail } from '../auth/harness.ts';
import { expectAbsent } from '../support/absence.ts';
import {
  confirmTokenFrom,
  countMails,
  mailCountNow,
  createAccountTestApp,
  json,
  mailsTo,
  NEW_PASSWORD,
  PASSWORD,
  waitForMail,
} from './account-harness.ts';

// Spec eigen-account, part 2: sessions (AC-6, AC-7), changing the email address (AC-8 to AC-11) and the closed paths
// and hooks that part 1 does not cover yet (AC-13, AC-14 for /change-email). Real database, Better Auth and Mailpit
// (`pnpm test:db`).
const t = createAccountTestApp();
afterAll(async () => {
  await t.close();
});

const SUBJECT_OLD = mailTexts.confirmOld.subject;
const SUBJECT_NEW = mailTexts.verifyNew.subject;
const SUBJECT_TAKEN = mailTexts.addressTaken.subject;
const SUBJECT_CHANGED = mailTexts.emailChanged.subject;
const FIREFOX_WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:128.0) Gecko/20100101 Firefox/128.0';
const DAY = 24 * 60 * 60;

const sessionList = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      device: z.string().nullable(),
      createdAt: z.string(),
      lastActiveAt: z.string(),
      current: z.boolean(),
    }),
  ),
});

async function listSessions(browser: Browser) {
  const response = await t.call(browser, 'GET /api/me/sessions');
  expect(response.status).toBe(200);
  return sessionList.parse(await json(response)).items;
}

// ---------------------------------------------------------------------------------------------------------------------
// Sessions
// ---------------------------------------------------------------------------------------------------------------------
describe('GET /api/me/sessions', () => {
  test('AC-6: two sessions: exactly one is current; no tokens, IP or user-agent in the response', async () => {
    const { browser, email, userId } = await t.account('user');
    await t.signIn(email);

    const response = await t.call(browser, 'GET /api/me/sessions');
    const raw = JSON.stringify(await json(response));
    const items = sessionList.parse(JSON.parse(raw)).items;

    expect(response.status).toBe(200);
    expect(items).toHaveLength(2);
    expect(items.filter((item) => item.current)).toHaveLength(1);
    for (const stored of await t.sessionsOf(userId)) expect(raw).not.toContain(stored.token);
    expectAbsent(raw, /ipAddress|userAgent|token/i, { recognizes: ['"ipAddress":', '"userAgent":', '"token":'] });
    for (const item of items) {
      expect(Number.isNaN(Date.parse(item.createdAt))).toBe(false);
      expect(Number.isNaN(Date.parse(item.lastActiveAt))).toBe(false);
    }
  });

  test('"current" is the session of the caller: the other browser sees the reverse', async () => {
    const { browser, email } = await t.account('user');
    const other = await t.signIn(email);

    const mine = await listSessions(browser);
    const theirs = await listSessions(other);

    expect(mine.find((item) => item.current)?.id).toBe(theirs.find((item) => !item.current)?.id);
    expect(mine.find((item) => !item.current)?.id).toBe(theirs.find((item) => item.current)?.id);
  });

  test('eigen-account/AC-44: the device comes from the user-agent ("Firefox, Windows"); without a user-agent it is null', async () => {
    const { email } = await t.account('user');
    const firefox = new Browser(t.app);
    const signIn = await t.callWith(firefox, 'POST /api/auth/sign-in/email', {
      body: { email, password: PASSWORD },
      headers: { 'user-agent': FIREFOX_WINDOWS },
    });
    expect(signIn.status).toBe(200);
    const bare = await t.signIn(email);

    // The schema of the list requires the key `device`, so a missing key is not taken for null.
    const devices = (await listSessions(bare)).map((item) => item.device);

    expect(devices).toHaveLength(3);
    expect(devices.filter((device) => device === null)).toHaveLength(2);
    expect(devices.filter((device) => device !== null)).toStrictEqual(['Firefox, Windows']);
  });

  test('a session older than 7 days is not in the list', async () => {
    const { browser, email, userId } = await t.account('user');
    await t.signIn(email);
    // The first session is that of `browser`; make the second 8 days old.
    const [, second] = await t.sessionsOf(userId);
    await t.ageSession(second?.token ?? '', 8 * DAY);

    const items = await listSessions(browser);

    expect(items).toHaveLength(1);
    expect(items[0]?.current).toBe(true);
  });

  test('anonymous: 401 UNAUTHENTICATED', async () => {
    const response = await t.call(new Browser(t.app), 'GET /api/me/sessions');

    expect([response.status, await json(response)]).toMatchObject([401, { code: 'UNAUTHENTICATED' }]);
  });

  test('admin without MFA: 403 MFA_REQUIRED', async () => {
    const { browser } = await t.account('admin');
    const response = await t.call(browser, 'GET /api/me/sessions');

    expect([response.status, await json(response)]).toMatchObject([403, { code: 'MFA_REQUIRED' }]);
  });
});

describe('DELETE /api/me/sessions/:id', () => {
  test('AC-6: ending another session: gone from the list and that browser gets 401; still signed in yourself', async () => {
    const { browser, email } = await t.account('user');
    const other = await t.signIn(email);
    const target = (await listSessions(browser)).find((item) => !item.current);

    const response = await t.call(browser, `DELETE /api/me/sessions/${target?.id ?? ''}`);

    expect([response.status, await json(response)]).toStrictEqual([200, null]);
    expect((await other.get('/api/me')).status).toBe(401);
    expect((await browser.get('/api/me')).status).toBe(200);
    const items = await listSessions(browser);
    expect(items).toHaveLength(1);
    expect(items.map((item) => item.id)).not.toContain(target?.id);
  });

  test('the own session via DELETE: 400 VALIDATION and the session keeps working', async () => {
    const { browser } = await t.account('user');
    const own = (await listSessions(browser)).find((item) => item.current);

    const response = await t.call(browser, `DELETE /api/me/sessions/${own?.id ?? ''}`);

    expect([response.status, await json(response)]).toMatchObject([400, { code: 'VALIDATION' }]);
    expect((await browser.get('/api/me')).status).toBe(200);
    expect(await listSessions(browser)).toHaveLength(1);
  });

  test('a session of another account: 404 NOT_FOUND, and that session keeps existing', async () => {
    const mine = await t.account('user');
    const theirs = await t.account('user');
    const foreign = (await listSessions(theirs.browser))[0];

    const response = await t.call(mine.browser, `DELETE /api/me/sessions/${foreign?.id ?? ''}`);

    expect([response.status, await json(response)]).toMatchObject([404, { code: 'NOT_FOUND' }]);
    expect((await theirs.browser.get('/api/me')).status).toBe(200);
    expect(await listSessions(theirs.browser)).toHaveLength(1);
  });

  test('an unknown ID gives the same answer as one of another account (no enumeration)', async () => {
    const mine = await t.account('user');
    const theirs = await t.account('user');
    const foreign = (await listSessions(theirs.browser))[0];

    const known = await t.call(mine.browser, `DELETE /api/me/sessions/${foreign?.id ?? ''}`);
    const unknown = await t.call(mine.browser, 'DELETE /api/me/sessions/does-not-exist');

    expect(unknown.status).toBe(known.status);
    expect(await json(unknown)).toMatchObject({ code: 'NOT_FOUND' });
  });

  test('too long ID: 400 VALIDATION', async () => {
    const { browser } = await t.account('user');
    const response = await t.call(browser, `DELETE /api/me/sessions/${'a'.repeat(201)}`);

    expect([response.status, await json(response)]).toMatchObject([400, { code: 'VALIDATION' }]);
  });

  test('anonymous: 401 UNAUTHENTICATED', async () => {
    const response = await t.call(new Browser(t.app), 'DELETE /api/me/sessions/x');

    expect([response.status, await json(response)]).toMatchObject([401, { code: 'UNAUTHENTICATED' }]);
  });

  test('admin without MFA: 403 MFA_REQUIRED', async () => {
    const { browser } = await t.account('admin');
    const response = await t.call(browser, 'DELETE /api/me/sessions/x');

    expect([response.status, await json(response)]).toMatchObject([403, { code: 'MFA_REQUIRED' }]);
  });
});

describe('POST /api/me/sessions/revoke-others', () => {
  test('AC-7: three sessions: only the own one stays; the other two get 401', async () => {
    const { browser, email } = await t.account('user');
    const second = await t.signIn(email);
    const third = await t.signIn(email);

    const response = await t.call(browser, 'POST /api/me/sessions/revoke-others', {});

    expect([response.status, await json(response)]).toStrictEqual([200, null]);
    expect((await second.get('/api/me')).status).toBe(401);
    expect((await third.get('/api/me')).status).toBe(401);
    expect((await browser.get('/api/me')).status).toBe(200);
    const items = await listSessions(browser);
    expect(items).toHaveLength(1);
    expect(items[0]?.current).toBe(true);
  });

  test('does not touch the sessions of other accounts', async () => {
    const mine = await t.account('user');
    const theirs = await t.account('user');

    await t.call(mine.browser, 'POST /api/me/sessions/revoke-others', {});

    expect((await theirs.browser.get('/api/me')).status).toBe(200);
  });

  test('with an unknown field in the body: 400 VALIDATION (strict)', async () => {
    const { browser } = await t.account('user');
    const response = await t.call(browser, 'POST /api/me/sessions/revoke-others', { userId: 'other' });

    expect([response.status, await json(response)]).toMatchObject([400, { code: 'VALIDATION' }]);
  });

  test('anonymous: 401 UNAUTHENTICATED', async () => {
    const response = await t.call(new Browser(t.app), 'POST /api/me/sessions/revoke-others', {});

    expect([response.status, await json(response)]).toMatchObject([401, { code: 'UNAUTHENTICATED' }]);
  });

  test('admin without MFA: 403 MFA_REQUIRED and the other sessions stay', async () => {
    const { browser, email } = await t.account('admin');
    const other = await t.signIn(email);
    const response = await t.call(browser, 'POST /api/me/sessions/revoke-others', {});

    expect([response.status, await json(response)]).toMatchObject([403, { code: 'MFA_REQUIRED' }]);
    expect((await other.get('/api/me')).status).not.toBe(401);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Changing the email address
// ---------------------------------------------------------------------------------------------------------------------
async function requestChange(browser: Browser, newEmail: string): Promise<Response> {
  return t.call(browser, 'POST /api/auth/change-email', { newEmail });
}

async function confirm(browser: Browser, token: string): Promise<Response> {
  return t.call(browser, 'POST /api/me/email/bevestigen', { token });
}

describe('POST /api/auth/change-email and /api/me/email/bevestigen', () => {
  test('AC-8: confirming both links; new address active, old address closed, other session gone, notice to the old address', async () => {
    const { browser, email } = await t.account('user');
    const other = await t.signIn(email);
    const nieuw = uniqueEmail('new');

    const request = await requestChange(browser, nieuw);
    expect([request.status, await json(request)]).toStrictEqual([200, { status: true }]);
    const first = await waitForMail(email, SUBJECT_OLD);
    expect(first.text).toContain(nieuw);
    expect(first.text).toContain(mailTexts.confirmOld.action);
    expect(await countMails(nieuw)).toBe(0);

    const step1 = await confirm(browser, confirmTokenFrom(first.text));
    expect([step1.status, await json(step1)]).toStrictEqual([200, { stap: 'oud' }]);
    const second = await waitForMail(nieuw, SUBJECT_NEW);
    expect(second.text).toContain(mailTexts.verifyNew.action);
    expect(await json(await browser.get('/api/me'))).toMatchObject({ email });

    const step2 = await confirm(browser, confirmTokenFrom(second.text));
    expect([step2.status, await json(step2)]).toStrictEqual([200, { stap: 'nieuw' }]);

    expect(await json(await browser.get('/api/me'))).toMatchObject({ email: nieuw });
    await expect(t.signIn(nieuw)).resolves.toBeInstanceOf(Browser);
    await expect(t.signIn(email)).rejects.toThrow();
    expect((await other.get('/api/me')).status).toBe(401);
    expect((await browser.get('/api/me')).status).toBe(200);
    const notice = await waitForMail(email, SUBJECT_CHANGED);
    expect(notice.text).toContain(nieuw);
    // No app name in this Better Auth, so the mail names the host of the origin.
    expect(notice.text).toContain(mailTexts.emailChanged.intro(new URL(APP_ORIGIN).hostname, nieuw));
  });

  test('after step 2 the address is verified (emailVerified)', async () => {
    const { browser, email, userId } = await t.account('user');
    const nieuw = uniqueEmail('new');
    await requestChange(browser, nieuw);
    const first = await waitForMail(email, SUBJECT_OLD);
    await confirm(browser, confirmTokenFrom(first.text));
    const second = await waitForMail(nieuw, SUBJECT_NEW);
    await confirm(browser, confirmTokenFrom(second.text));

    const { rows } = await t.authDb.query<{ email: string; emailVerified: boolean }>(
      'select email, "emailVerified" from "user" where id = $1',
      [userId],
    );
    expect(rows[0]).toStrictEqual({ email: nieuw, emailVerified: true });
  });

  test('AC-9: a taken address: the same answer as for a free address, the taken address gets nothing, the old one the neutral mail', async () => {
    const { browser, email } = await t.account('user');
    const owner = await t.account('user');
    const before = await mailCountNow(owner.email);
    const free = await requestChange((await t.account('user')).browser, uniqueEmail('free'));

    const response = await requestChange(browser, owner.email);

    expect([response.status, await json(response)]).toStrictEqual([free.status, await json(free)]);
    const notice = await waitForMail(email, SUBJECT_TAKEN);
    expect(notice.text).toContain(owner.email);
    expect(notice.text).toContain(mailTexts.addressTaken.intro(new URL(APP_ORIGIN).hostname, owner.email));
    expect((await mailsTo(email)).map((mail) => mail.subject)).not.toContain(SUBJECT_OLD);
    expect(await countMails(owner.email)).toBe(before);
    expect(await json(await browser.get('/api/me'))).toMatchObject({ email });
  });

  test('a taken address in different case counts as taken too', async () => {
    const { browser, email } = await t.account('user');
    const owner = await t.account('user');

    const response = await requestChange(browser, owner.email.toUpperCase());

    expect([response.status, await json(response)]).toStrictEqual([200, { status: true }]);
    await waitForMail(email, SUBJECT_TAKEN);
  });

  test('AC-10: a session older than 10 minutes: 403 SESSION_NOT_FRESH and no mail goes out', async () => {
    const { browser, email, userId } = await t.account('user');
    const [session] = await t.sessionsOf(userId);
    await t.ageSession(session?.token ?? '', 11 * 60);
    const before = await mailCountNow(email);

    const response = await requestChange(browser, uniqueEmail('new'));

    expect([response.status, await json(response)]).toMatchObject([403, { code: 'SESSION_NOT_FRESH' }]);
    expect(await countMails(email)).toBe(before);
  });

  test('a session of 9 minutes is still fresh', async () => {
    const { browser, userId } = await t.account('user');
    const [session] = await t.sessionsOf(userId);
    await t.ageSession(session?.token ?? '', 9 * 60);

    const response = await requestChange(browser, uniqueEmail('new'));

    expect(response.status).toBe(200);
  });

  test('eigen-account/AC-14: user with TOTP and a password session: 403 MFA_REQUIRED, no mail', async () => {
    const { browser, email, userId } = await t.account('user');
    await t.enableTotp(browser);
    await t.authDb.query(`update session set session_strength = 'password' where "userId" = $1`, [userId]);
    const before = await mailCountNow(email);

    const response = await requestChange(browser, uniqueEmail('new'));

    expect([response.status, await json(response)]).toMatchObject([403, { code: 'MFA_REQUIRED' }]);
    expect(await countMails(email)).toBe(before);
  });

  test('not signed in: 401 and no mail', async () => {
    const { email } = await t.account('user');
    const before = await mailCountNow(email);

    const response = await requestChange(new Browser(t.app), uniqueEmail('new'));

    expect(response.status).toBe(401);
    expect(await countMails(email)).toBe(before);
  });

  test.each([
    ['not an email address', 'not-an-address'],
    ['empty', ''],
  ])('invalid new address (%s): 400 and no mail', async (_, newEmail) => {
    const { browser, email } = await t.account('user');
    const before = await mailCountNow(email);

    const response = await requestChange(browser, newEmail);

    expect(response.status).toBe(400);
    expect(await countMails(email)).toBe(before);
  });

  test('the same address (also in different case): 400 and no mail', async () => {
    const { browser, email } = await t.account('user');
    const before = await mailCountNow(email);

    const response = await requestChange(browser, email.toUpperCase());

    expect(response.status).toBe(400);
    expect(await countMails(email)).toBe(before);
  });

  test('AC-11: anonymous with a valid link: 401 UNAUTHENTICATED and nothing changes', async () => {
    const { browser, email } = await t.account('user');
    await requestChange(browser, uniqueEmail('new'));
    const token = confirmTokenFrom((await waitForMail(email, SUBJECT_OLD)).text);

    const response = await confirm(new Browser(t.app), token);

    expect([response.status, await json(response)]).toMatchObject([401, { code: 'UNAUTHENTICATED' }]);
    expect(await json(await browser.get('/api/me'))).toMatchObject({ email });
  });

  test('AC-11: another signed-in user with the link of someone else: 409 EMAIL_LINK_INVALID, nothing changes', async () => {
    const owner = await t.account('user');
    const intruder = await t.account('user');
    const nieuw = uniqueEmail('new');
    await requestChange(owner.browser, nieuw);
    const token = confirmTokenFrom((await waitForMail(owner.email, SUBJECT_OLD)).text);

    const response = await confirm(intruder.browser, token);

    expect([response.status, await json(response)]).toMatchObject([409, { code: 'EMAIL_LINK_INVALID' }]);
    expect(await countMails(nieuw)).toBe(0);
    expect(await json(await owner.browser.get('/api/me'))).toMatchObject({ email: owner.email });
    expect(await json(await intruder.browser.get('/api/me'))).toMatchObject({ email: intruder.email });
  });

  test('a forged or unknown token: 409 EMAIL_LINK_INVALID', async () => {
    const { browser } = await t.account('user');
    const response = await confirm(browser, 'this.is.not.a.token');

    expect([response.status, await json(response)]).toMatchObject([409, { code: 'EMAIL_LINK_INVALID' }]);
  });

  test.each([
    ['empty token', { token: '' }],
    ['too long token', { token: 'a'.repeat(2001) }],
    ['without token', {}],
    ['unknown field', { token: 'x', userId: 'other' }],
  ])('invalid input (%s): 400 VALIDATION', async (_, body) => {
    const { browser } = await t.account('user');
    const response = await t.call(browser, 'POST /api/me/email/bevestigen', body);

    expect([response.status, await json(response)]).toMatchObject([400, { code: 'VALIDATION' }]);
  });

  test('anonymous: 401; admin without MFA: 403 MFA_REQUIRED', async () => {
    const anonymous = await confirm(new Browser(t.app), 'x');
    const { browser } = await t.account('admin');
    const admin = await confirm(browser, 'x');

    expect([anonymous.status, await json(anonymous)]).toMatchObject([401, { code: 'UNAUTHENTICATED' }]);
    expect([admin.status, await json(admin)]).toMatchObject([403, { code: 'MFA_REQUIRED' }]);
  });

  test('the address gets taken between request and confirmation: step 2 gives 409 EMAIL_LINK_INVALID and nothing changes', async () => {
    const { browser, email } = await t.account('user');
    const other = await t.signIn(email);
    const nieuw = uniqueEmail('new');
    await requestChange(browser, nieuw);
    await confirm(browser, confirmTokenFrom((await waitForMail(email, SUBJECT_OLD)).text));
    const second = confirmTokenFrom((await waitForMail(nieuw, SUBJECT_NEW)).text);
    await inviteUser(t.auth, { name: 'Other', email: nieuw });

    const response = await confirm(browser, second);

    expect([response.status, await json(response)]).toMatchObject([409, { code: 'EMAIL_LINK_INVALID' }]);
    expect(await json(await browser.get('/api/me'))).toMatchObject({ email });
    expect((await other.get('/api/me')).status).toBe(200);
    expect(await countMails(email, SUBJECT_CHANGED)).toBe(0);
  });

  // Changed by spec inloggat-dichten/AC-6 (ADR 0075): a link works once; before, link 1 sent mail 2 again.
  test('inloggat-dichten/AC-6: link 1 opened again within its validity: 409 EMAIL_LINK_INVALID and one mail 2', async () => {
    const { browser, email } = await t.account('user');
    const nieuw = uniqueEmail('new');
    await requestChange(browser, nieuw);
    const token = confirmTokenFrom((await waitForMail(email, SUBJECT_OLD)).text);

    const once = await confirm(browser, token);
    const twice = await confirm(browser, token);

    expect([once.status, await json(once)]).toStrictEqual([200, { stap: 'oud' }]);
    expect([twice.status, await json(twice)]).toMatchObject([409, { code: 'EMAIL_LINK_INVALID' }]);
    expect(await countMails(nieuw, SUBJECT_NEW)).toBe(1);
  });

  test('link 2 no longer works after use: 409 EMAIL_LINK_INVALID', async () => {
    const { browser, email } = await t.account('user');
    const nieuw = uniqueEmail('new');
    await requestChange(browser, nieuw);
    await confirm(browser, confirmTokenFrom((await waitForMail(email, SUBJECT_OLD)).text));
    const token = confirmTokenFrom((await waitForMail(nieuw, SUBJECT_NEW)).text);
    expect((await confirm(browser, token)).status).toBe(200);

    const again = await confirm(browser, token);

    expect([again.status, await json(again)]).toMatchObject([409, { code: 'EMAIL_LINK_INVALID' }]);
    expect(await json(await browser.get('/api/me'))).toMatchObject({ email: nieuw });
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Closed paths and hooks that part 1 does not cover yet (AC-13). In part 1 list-sessions etc. go only with POST; Better
// Auth knows list-sessions as GET, and a method that does not fit gives 404 anyway. So here also the real method.
// ---------------------------------------------------------------------------------------------------------------------
describe('closed paths (eigen-account/AC-13), real method and with a session', () => {
  test('GET /api/auth/list-sessions with a session: 404 (no tokens to the browser)', async () => {
    const { browser } = await t.account('user');
    const response = await browser.get('/api/auth/list-sessions');

    expect(response.status).toBe(404);
    expectAbsent(await response.text(), /token/i, { recognizes: ['"token":', '"sessionToken":'] });
  });

  test('GET /api/auth/list-sessions anonymous: 404', async () => {
    expect((await new Browser(t.app).get('/api/auth/list-sessions')).status).toBe(404);
  });

  test('GET /api/auth/verify-email with a session and a real token: 404 and the address stays', async () => {
    const { browser, email } = await t.account('user');
    await requestChange(browser, uniqueEmail('new'));
    const token = confirmTokenFrom((await waitForMail(email, SUBJECT_OLD)).text);

    const response = await browser.get(`/api/auth/verify-email?token=${encodeURIComponent(token)}`);

    expect(response.status).toBe(404);
    expect(await json(await browser.get('/api/me'))).toMatchObject({ email });
    expect(await countMails(email, SUBJECT_CHANGED)).toBe(0);
  });

  test('POST /api/auth/send-verification-email with a session: 404 and no mail', async () => {
    const { browser, email } = await t.account('user');
    const before = await mailCountNow(email);

    const response = await browser.post('/api/auth/send-verification-email', { email });

    expect(response.status).toBe(404);
    expect(await countMails(email)).toBe(before);
  });

  test.each([
    ['POST', '/api/auth/delete-user'],
    ['POST', '/api/auth/update-user'],
    ['POST', '/api/auth/update-session'],
    ['POST', '/api/auth/revoke-session'],
  ])('%s %s anonymous: 404', async (method, path) => {
    const response = await t.call(new Browser(t.app), `${method} ${path}`, {});

    expect(response.status).toBe(404);
  });

  test('POST /api/auth/revoke-session with a real session token: 404 and the session stays', async () => {
    const { browser, userId, email } = await t.account('user');
    const other = await t.signIn(email);
    const [, second] = await t.sessionsOf(userId);

    const response = await browser.post('/api/auth/revoke-session', { token: second?.token });

    expect(response.status).toBe(404);
    expect((await other.get('/api/me')).status).toBe(200);
  });
});

describe('change-password: rules that part 1 does not cover yet', () => {
  test('after a password change the list shows one session (current) and the new session works on /api/me/sessions', async () => {
    const { browser, email } = await t.account('user');
    await t.signIn(email);
    await browser.post('/api/auth/change-password', {
      currentPassword: PASSWORD,
      newPassword: NEW_PASSWORD,
      revokeOtherSessions: true,
    });

    const items = await listSessions(browser);

    expect(items).toHaveLength(1);
    expect(items[0]?.current).toBe(true);
  });
});
