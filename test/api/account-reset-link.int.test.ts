import { afterAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import * as limits from '../../src/core/shared/limits.ts';
import { accountContracts, accountPaths } from '../../src/shared/account.ts';
import { APP_ORIGIN, Browser, freshTotp, uniqueEmail } from '../auth/harness.ts';
import { closeMailWorkerHarness, deliverQueued } from '../jobs/mail-worker-harness.ts';
import {
  countMails,
  createAccountTestApp,
  json,
  mailCountNow,
  mailsTo,
  NEW_PASSWORD,
  PASSWORD,
} from './account-harness.ts';

const { inviteContract } = accountContracts;

// Sending a reset link (spec accountbeheer-uitbreiding, namespace accounts): accounts/AC-16 and the reset-link part of
// accounts/AC-19, the status mapping, the TTL, the race of two requests, the session and TOTP rules after the reset
// and the audit row core.account.reset_link, against the real database, Better Auth and Mailpit (`pnpm test:db`).
const t = createAccountTestApp();
afterAll(async () => {
  await Promise.all([closeMailWorkerHarness(), t.close()]);
});

// The reset mail no longer goes out synchronously after the commit: the route puts a core.password_reset row in the
// outbox (app.enqueue_mail) and the worker makes the link and sends the mail (spec mail-outbox, part D). Whoever
// expects a mail first runs a round of core.mail (same pattern as test/api/mail-outbox-reset.int.test.ts).
const deliver = (userId: string) => deliverQueued(t.auth, userId);

const RESET = (id: string) => `POST /api/accounts/${id}/reset-link`;
const INVITE = 'POST /api/accounts/invite';
const BLOCK = (id: string) => `POST /api/accounts/${id}/block`;
const DEACTIVATE = (id: string) => `POST /api/accounts/${id}/deactivate`;
const RESET_SUBJECT = `Nieuw wachtwoord instellen voor ${new URL(APP_ORIGIN).hostname}`;

// The TTL is in limits.ts only after the build; until then the first assertion here fails, not an import.
function resetTtl(): number {
  const value: unknown = Reflect.get(limits, 'RESET_LINK_TTL_SECONDS');
  expect(value).toBe(3600);
  return Number(value);
}

async function mfaAdmin(name = 'Admin') {
  const admin = await t.account('admin', name);
  await t.enableTotp(admin.browser);
  return admin;
}

// The reset mail has the link `/uitnodiging?token=…&soort=reset`; the harness's tokenFrom would include `&soort=reset`.
function resetTokenFrom(text: string): string {
  const afterPath = text.split(`${APP_ORIGIN}${accountPaths.invitation}`)[1] ?? '';
  const match = /^\?token=([^&\s]+)&soort=reset/.exec(afterPath);
  if (match?.[1] === undefined) throw new Error('no reset link (soort=reset) in the mail');
  return decodeURIComponent(match[1]);
}

// Waits until there are `count` reset mails to the address and returns them (newest first).
async function resetMails(email: string, count = 1) {
  await expect.poll(() => mailCountNow(email, RESET_SUBJECT), { timeout: 10_000 }).toBeGreaterThanOrEqual(count);
  return (await mailsTo(email)).filter((mail) => mail.subject === RESET_SUBJECT);
}

async function requestReset(admin: Browser, id: string): Promise<Response> {
  return t.call(admin, RESET(id), {});
}

const applyReset = (token: string) =>
  new Browser(t.app).post('/api/auth/reset-password', { token, newPassword: NEW_PASSWORD });

async function tokenRows(token: string): Promise<number> {
  const { rows } = await t.authDb.query('select 1 from verification where identifier = $1', [
    `reset-password:${token}`,
  ]);
  return rows.length;
}

// Does the token row expire at the latest at now + TTL (database time)?
async function expiresWithin(token: string, seconds: number): Promise<boolean | undefined> {
  const { rows } = await t.authDb.query<{ ok: boolean }>(
    `select "expiresAt" <= now() + make_interval(secs => $2) as ok from verification where identifier = $1`,
    [`reset-password:${token}`, seconds],
  );
  return rows[0]?.ok;
}

const auditRow = z.object({
  action: z.string(),
  actor_id: z.string().nullable(),
  target_type: z.string().nullable(),
  target_id: z.string().nullable(),
  details: z.record(z.string(), z.unknown()),
});

// Like test/api/account-revoke.int.test.ts: read as app_definer (policy audit_log_definer_select).
async function auditRowsFor(requestId: string) {
  const client = await t.migrator.connect();
  try {
    await client.query('begin');
    await client.query('set local role app_definer');
    const { rows } = await client.query(
      'select action, actor_id, target_type, target_id, details from app.audit_log where request_id = $1 order by action',
      [requestId],
    );
    return rows.map((row) => auditRow.parse(row));
  } finally {
    await client.query('rollback').catch(() => undefined);
    client.release();
  }
}

function requestIdOf(response: Response): string {
  const id = response.headers.get('x-request-id');
  if (id === null) throw new Error('no X-Request-Id in the response');
  return id;
}

describe('POST /api/accounts/:id/reset-link: permissions and input (spec accounts/AC-19)', () => {
  test('not signed in: 401 UNAUTHENTICATED', async () => {
    const response = await t.call(new Browser(t.app), RESET('x'), {});

    expect([response.status, await json(response)]).toMatchObject([401, { code: 'UNAUTHENTICATED' }]);
  });

  test('accounts/AC-19: user, also with TOTP: 403 FORBIDDEN and no mail', async () => {
    const target = await t.account('user', 'Target');
    const user = await t.account('user', 'Ordinary User');
    await t.enableTotp(user.browser);
    const before = await mailCountNow(target.email, RESET_SUBJECT);

    const response = await requestReset(user.browser, target.userId);

    expect([response.status, await json(response)]).toMatchObject([403, { code: 'FORBIDDEN' }]);
    expect(await countMails(target.email, RESET_SUBJECT)).toBe(before);
  });

  test('accounts/AC-19: admin without MFA: 403 MFA_REQUIRED and no mail', async () => {
    const target = await t.account('user', 'Target');
    const zonderMfa = await t.account('admin', 'Without MFA');
    const before = await mailCountNow(target.email, RESET_SUBJECT);

    const response = await requestReset(zonderMfa.browser, target.userId);

    expect([response.status, await json(response)]).toMatchObject([403, { code: 'MFA_REQUIRED' }]);
    expect(await countMails(target.email, RESET_SUBJECT)).toBe(before);
  });

  // POST reads the body (create-app.ts), so the extra field goes in the body; .strict() refuses it.
  test.each([
    ['extra field in the body', 'something', { rol: 'admin' }],
    ['an id of more than 200 characters', 'x'.repeat(201), {}],
  ])('accounts/AC-16: %s: 400 VALIDATION, before the handler', async (_case, id, body) => {
    const admin = await mfaAdmin();

    const response = await t.call(admin.browser, RESET(id), body);

    expect([response.status, await json(response)]).toMatchObject([400, { code: 'VALIDATION' }]);
  });

  test('accounts/AC-16: an unknown id: 404 NOT_FOUND', async () => {
    const admin = await mfaAdmin();

    const response = await requestReset(admin.browser, 'does-not-exist');

    expect([response.status, await json(response)]).toMatchObject([404, { code: 'NOT_FOUND' }]);
  });
});

describe('status mapping (RLS safety net, edge cases)', () => {
  test('invited: 409 ACCOUNT_INVITED and no reset mail', async () => {
    const admin = await mfaAdmin();
    const email = uniqueEmail('reset-invited');
    const invite = await t.call(admin.browser, INVITE, { naam: 'Not Yet Active', email, rol: 'user' });
    const { id } = inviteContract.output.parse(await json(invite));

    const response = await requestReset(admin.browser, id);

    expect([response.status, await json(response)]).toMatchObject([409, { code: 'ACCOUNT_INVITED' }]);
    expect(await countMails(email, RESET_SUBJECT)).toBe(0);
  });

  test('blocked: 409 ACCOUNT_BLOCKED and no reset mail', async () => {
    const admin = await mfaAdmin();
    const user = await t.account('user', 'Blocked');
    expect((await t.call(admin.browser, BLOCK(user.userId), {})).status).toBe(200);

    const response = await requestReset(admin.browser, user.userId);

    expect([response.status, await json(response)]).toMatchObject([409, { code: 'ACCOUNT_BLOCKED' }]);
    expect(await countMails(user.email, RESET_SUBJECT)).toBe(0);
  });

  test('deactivated: 409 ACCOUNT_DEACTIVATED and no reset mail', async () => {
    const admin = await mfaAdmin();
    const user = await t.account('user', 'Deactivated');
    expect((await t.call(admin.browser, DEACTIVATE(user.userId), {})).status).toBe(200);

    const response = await requestReset(admin.browser, user.userId);

    expect([response.status, await json(response)]).toMatchObject([409, { code: 'ACCOUNT_DEACTIVATED' }]);
    expect(await countMails(user.email, RESET_SUBJECT)).toBe(0);
  });

  test('a refused request writes no audit row', async () => {
    const admin = await mfaAdmin();
    const user = await t.account('user', 'Blocked');
    await t.call(admin.browser, BLOCK(user.userId), {});

    const response = await requestReset(admin.browser, user.userId);

    expect(response.status).toBe(409);
    expect(await auditRowsFor(requestIdOf(response))).toStrictEqual([]);
  });
});

describe('sending a reset link (accounts/AC-16)', () => {
  test('accounts/AC-16: the reset mail is in Mailpit with a link to /uitnodiging?token=…&soort=reset', async () => {
    const admin = await mfaAdmin();
    const user = await t.account('user', 'Rita Reset');

    const response = await requestReset(admin.browser, user.userId);

    expect([response.status, await json(response)]).toStrictEqual([200, null]);
    await deliver(user.userId);
    const [mail] = await resetMails(user.email);
    expect(mail?.text).toContain(
      'Een beheerder heeft een link voor je aangevraagd om een nieuw wachtwoord in te stellen.',
    );
    expect(mail?.text).toContain('De link is 1 uur geldig.');
    expect(mail?.text).toContain(`${APP_ORIGIN}${accountPaths.invitation}?token=`);
    expect(mail?.text).toContain('&soort=reset');
  });

  test('accounts/AC-16: an earlier reset link no longer works after a new one', async () => {
    const admin = await mfaAdmin();
    const user = await t.account('user', 'Rita Reset');
    expect((await requestReset(admin.browser, user.userId)).status).toBe(200);
    await deliver(user.userId);
    const first = resetTokenFrom((await resetMails(user.email))[0]?.text ?? '');

    expect((await requestReset(admin.browser, user.userId)).status).toBe(200);
    await deliver(user.userId);
    const [latest] = await resetMails(user.email, 2);
    const second = resetTokenFrom(latest?.text ?? '');

    expect(second).not.toBe(first);
    expect(await tokenRows(first)).toBe(0);
    expect((await applyReset(first)).status).toBe(400);
    expect((await applyReset(second)).status).toBe(200);
  });

  test('accounts/AC-16: the token row expires at the latest at now + RESET_LINK_TTL_SECONDS, also right after the mail arrived', async () => {
    const ttl = resetTtl();
    const admin = await mfaAdmin();
    const user = await t.account('user', 'Rita Reset');
    expect((await requestReset(admin.browser, user.userId)).status).toBe(200);
    await deliver(user.userId);

    const token = resetTokenFrom((await resetMails(user.email))[0]?.text ?? '');

    expect(await expiresWithin(token, ttl)).toBe(true);
  });

  test('accounts/AC-16: two simultaneous requests: no token row expires later than now + TTL', async () => {
    const ttl = resetTtl();
    const admin = await mfaAdmin();
    const user = await t.account('user', 'Rita Reset');

    const [one, two] = await Promise.all([
      requestReset(admin.browser, user.userId),
      requestReset(admin.browser, user.userId),
    ]);

    expect([one.status, two.status]).toStrictEqual([200, 200]);
    // Two requests interleave; the outbox keeps one row of them (outbox/AC-42). The number of mails is therefore one or
    // two; the TTL requirement holds for every token row that remains.
    await deliver(user.userId);
    await resetMails(user.email, 1);
    const { rows } = await t.authDb.query(
      `select 1 from verification where identifier like 'reset-password:%' and value = $1
         and "expiresAt" > now() + make_interval(secs => $2)`,
      [user.userId, ttl],
    );
    expect(rows).toHaveLength(0);
  });

  test('accounts/AC-16: after setting it the old sessions are gone, the old password does not work and the new one does', async () => {
    const admin = await mfaAdmin();
    const user = await t.account('user', 'Rita Reset');
    const second = await t.signIn(user.email);
    expect((await user.browser.get('/api/me')).status).toBe(200);
    expect((await requestReset(admin.browser, user.userId)).status).toBe(200);
    await deliver(user.userId);
    // The current password keeps working until the reset.
    expect((await t.signIn(user.email)).cookies.size).toBeGreaterThan(0);

    const token = resetTokenFrom((await resetMails(user.email))[0]?.text ?? '');
    expect((await applyReset(token)).status).toBe(200);

    expect((await user.browser.get('/api/me')).status).toBe(401);
    expect((await second.get('/api/me')).status).toBe(401);
    expect(
      (await new Browser(t.app).post('/api/auth/sign-in/email', { email: user.email, password: PASSWORD })).status,
    ).not.toBe(200);
    const back = await t.signIn(user.email, NEW_PASSWORD);
    expect((await back.get('/api/me')).status).toBe(200);
  });

  test('accounts/AC-16: a sign-in attempt with the old password before the reset (TOTP challenge open) gives no session afterwards', async () => {
    const admin = await mfaAdmin();
    const user = await t.account('user', 'Tessa Totp');
    const totpURI = await t.enableTotp(user.browser);
    const pending = new Browser(t.app);
    const attempt = await pending.post('/api/auth/sign-in/email', { email: user.email, password: PASSWORD });
    expect(await json(attempt)).toMatchObject({ twoFactorRedirect: true });
    expect((await requestReset(admin.browser, user.userId)).status).toBe(200);
    await deliver(user.userId);
    const token = resetTokenFrom((await resetMails(user.email))[0]?.text ?? '');
    expect((await applyReset(token)).status).toBe(200);

    const verify = await pending.post('/api/auth/two-factor/verify-totp', { code: freshTotp(totpURI) });

    expect(verify.status).not.toBe(200);
    expect((await pending.get('/api/me')).status).toBe(401);
  });

  test('accounts/AC-16: a reset changes only the password: TOTP is still asked at sign-in', async () => {
    const admin = await mfaAdmin();
    const user = await t.account('user', 'Tessa Totp');
    const totpURI = await t.enableTotp(user.browser);
    expect((await requestReset(admin.browser, user.userId)).status).toBe(200);
    await deliver(user.userId);
    const token = resetTokenFrom((await resetMails(user.email))[0]?.text ?? '');
    expect((await applyReset(token)).status).toBe(200);

    const login = new Browser(t.app);
    const response = await login.post('/api/auth/sign-in/email', { email: user.email, password: NEW_PASSWORD });

    expect(await json(response)).toMatchObject({ twoFactorRedirect: true });
    expect((await login.get('/api/me')).status).toBe(401);
    const verify = await login.post('/api/auth/two-factor/verify-totp', { code: freshTotp(totpURI) });
    expect(verify.status).toBe(200);
    expect((await login.get('/api/me')).status).toBe(200);
  });

  test('accounts/AC-16: the API allows a reset link for the own account', async () => {
    const admin = await mfaAdmin();

    const response = await requestReset(admin.browser, admin.userId);

    expect([response.status, await json(response)]).toStrictEqual([200, null]);
    await deliver(admin.userId);
    expect(await resetMails(admin.email)).toHaveLength(1);
  });

  test('the audit row core.account.reset_link: target account, actor and request_id', async () => {
    const admin = await mfaAdmin();
    const user = await t.account('user', 'Rita Reset');

    const response = await requestReset(admin.browser, user.userId);

    expect(response.status).toBe(200);
    expect(await auditRowsFor(requestIdOf(response))).toStrictEqual([
      {
        action: 'core.account.reset_link',
        actor_id: admin.userId,
        target_type: 'account',
        target_id: user.userId,
        details: {},
      },
    ]);
  });
});
