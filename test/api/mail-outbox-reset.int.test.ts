import { mailTexts } from '../../src/core/api/mail/texts.ts';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { createAuth, sendCoreMail, AccountNotFoundError, type Auth } from '../../src/core/api/auth/index.ts';
import { testPasswordHashing } from '../../src/core/api/auth/testing.ts';
import { createPool, createWithJob } from '../../src/core/api/db/testing.ts';
import type { JobLog } from '../../src/core/api/jobs/index.ts';
import { createSmtpMailer } from '../../src/core/api/mail/smtp.ts';
import * as limits from '../../src/core/shared/limits.ts';
import { MAIL_BACKOFF_SECONDS } from '../../src/core/shared/limits.ts';
import { accountContracts } from '../../src/shared/account.ts';
import { APP_ORIGIN, Browser, required, uniqueEmail } from '../auth/harness.ts';
import { outboxRows, rejection, seedAccount, seedRow, setSendAfter } from '../jobs/mail-harness.ts';
import { closeMailWorkerHarness, deliverQueued, quiesceOutbox, runMailRound } from '../jobs/mail-worker-harness.ts';
import { createAccountTestApp, json, mailCountNow, mailsTo, NEW_PASSWORD } from './account-harness.ts';
import { accountPaths } from '../../src/shared/account.ts';

const { inviteContract } = accountContracts;

// The reset link via the outbox (spec mail-outbox, part D: outbox/AC-39 to AC-43), against the real stack: route,
// Better Auth, `core.mail` from coreJobs as app_jobs, Mailpit and the database (`pnpm test:db`, R-TEST-01). The route
// only puts a `core.password_reset` row in the outbox; the worker (one round, see test/jobs/mail-worker-harness.ts)
// makes the link and sends the mail. SMTP outage is a real unreachable SMTP URL. OV-15 (recommendation): an account
// that is not active gives last_error NOT_FOUND. The message text (outbox/AC-44) is in
// src/core/web/account/accounts/account-reset-link.test.tsx and e2e/.
const t = createAccountTestApp();
const jobsPool = createPool(required('JOBS_DATABASE_URL'), { applicationName: 'mail-outbox-reset-test', max: 4 });
const withJob = createWithJob(jobsPool);
const extraAuths: Auth[] = [];

// Better Auth with its own `sendMail` (the reset mail goes via Mailing, not via sendInvitation): SMTP unreachable,
// port 1 refuses the connection.
function smtpDown(): Auth {
  const unreachable = createSmtpMailer('smtp://127.0.0.1:1', 'no-reply@template.test', { requireTls: false });
  const auth = createAuth({
    origin: APP_ORIGIN,
    secret: required('AUTH_SECRET'),
    databaseUrl: required('AUTH_DATABASE_URL'),
    clientIpHeader: required('CLIENT_IP_HEADER'),
    paths: accountPaths,
    sendInvitation: () => Promise.resolve(),
    sendMail: unreachable,
    passwordHashing: testPasswordHashing,
    // This Better Auth only sends mail and handles no sign-in, so the policy is never asked.
    loginRequiresMfa: () => Promise.resolve(false),
  });
  extraAuths.push(auth);
  return auth;
}

beforeAll(async () => {
  await quiesceOutbox();
});
afterAll(async () => {
  await Promise.all([
    jobsPool.end(),
    closeMailWorkerHarness(),
    t.close(),
    ...extraAuths.map((auth) => auth.closePool()),
  ]);
});

let jobLogged: string[] = [];
const log: JobLog = (line) => {
  jobLogged.push(JSON.stringify(line));
};
let logged: string[] = [];
// Every test starts with an empty queue: rows of earlier tests can go first in the claim.
beforeEach(async () => {
  await quiesceOutbox();
  logged = [];
  jobLogged = [];
  const collect = (...args: unknown[]) => {
    logged.push(args.map((arg) => (typeof arg === 'string' ? arg : JSON.stringify(arg))).join(' '));
  };
  for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const)
    vi.spyOn(console, method).mockImplementation(collect);
});
afterEach(() => {
  vi.restoreAllMocks();
});

const RESET = (id: string) => `POST /api/accounts/${id}/reset-link`;
const INVITE = 'POST /api/accounts/invite';
const BLOCK = (id: string) => `POST /api/accounts/${id}/block`;
const DEACTIVATE = (id: string) => `POST /api/accounts/${id}/deactivate`;
const RESET_SUBJECT = mailTexts.passwordReset.subject(new URL(APP_ORIGIN).hostname);
const RESET_KIND = 'core.password_reset';

async function mfaAdmin() {
  const admin = await t.account('admin', 'Admin');
  await t.enableTotp(admin.browser);
  return admin;
}
type Admin = Awaited<ReturnType<typeof mfaAdmin>>;

const requestReset = (admin: Admin | { browser: Browser }, id: string) => t.call(admin.browser, RESET(id), {});
const round = (auth: Auth) => runMailRound(auth, { withJob, log });
const deliver = (auth: Auth, userId: string) => deliverQueued(auth, userId, { withJob, log });
const applyReset = (token: string) =>
  new Browser(t.app).post('/api/auth/reset-password', { token, newPassword: NEW_PASSWORD });

// The reset mails to an address (newest first).
async function resetMails(email: string) {
  return (await mailsTo(email)).filter((mail) => mail.subject === RESET_SUBJECT);
}

// The reset link has `&soort=reset`; tokenFrom from the harness would take that along.
function resetTokenFrom(text: string): string {
  const afterPath = text.split(`${APP_ORIGIN}${accountPaths.invitation}`)[1] ?? '';
  const match = /^\?token=([^&\s]+)&soort=reset/.exec(afterPath);
  if (match?.[1] === undefined) throw new Error('no reset link (soort=reset) in the mail');
  return decodeURIComponent(match[1]);
}

async function singleRow(userId: string) {
  const rows = await outboxRows(t.migrator, userId);
  expect(rows).toHaveLength(1);
  const [row] = rows;
  if (row === undefined) throw new Error('no row');
  return row;
}

// The reset token rows of a user (value = user id).
async function tokenCount(userId: string): Promise<number> {
  const { rows } = await t.authDb.query(
    `select 1 from verification where identifier like 'reset-password:%' and value = $1`,
    [userId],
  );
  return rows.length;
}

async function plantToken(userId: string): Promise<void> {
  await t.authDb.query(
    `insert into verification (id, identifier, value, "expiresAt") values ($1, $2, $3, now() + interval '1 hour')`,
    [`planted-${userId}`, `reset-password:planted-${userId}`, userId],
  );
}

async function expiresWithin(token: string, seconds: number): Promise<boolean | undefined> {
  const { rows } = await t.authDb.query<{ ok: boolean }>(
    `select "expiresAt" <= now() + make_interval(secs => $2) as ok from verification where identifier = $1`,
    [`reset-password:${token}`, seconds],
  );
  return rows[0]?.ok;
}

// The audit rows of a request for a target (only app_definer may read them, like in mail-outbox.int.test.ts).
async function auditActions(requestId: string | null, targetId: string): Promise<string[]> {
  const client = await t.migrator.connect();
  try {
    await client.query('begin');
    await client.query('set local role app_definer');
    const { rows } = await client.query<{ action: string }>(
      'select action from app.audit_log where request_id = $1 and target_id = $2 order by at',
      [requestId, targetId],
    );
    return rows.map((row) => row.action);
  } finally {
    await client.query('rollback');
    client.release();
  }
}

async function emailOf(userId: string): Promise<string> {
  const { rows } = await t.migrator.query<{ email: string }>('select email from better_auth."user" where id = $1', [
    userId,
  ]);
  const email = rows[0]?.email;
  if (email === undefined) throw new Error('no account');
  return email;
}

describe('reset link via the outbox (outbox/AC-39)', () => {
  test('outbox/AC-39: the route gives 200 without a mail; there is one core.password_reset row, the audit row from the same commit and no token yet', async () => {
    const admin = await mfaAdmin();
    const user = await t.account('user', 'Rita Reset');
    const before = await mailCountNow(user.email, RESET_SUBJECT);

    const response = await requestReset(admin, user.userId);

    expect([response.status, await json(response)]).toStrictEqual([200, null]);
    expect(await mailCountNow(user.email, RESET_SUBJECT)).toBe(before);
    expect(await singleRow(user.userId)).toMatchObject({
      kind: RESET_KIND,
      recipient: null,
      attempts: 0,
      sent_at: null,
      failed_at: null,
    });
    expect(await auditActions(response.headers.get('x-request-id'), user.userId)).toContain('core.account.reset_link');
    expect(await tokenCount(user.userId)).toBe(0);
  });

  test('outbox/AC-39: after one round of core.mail the reset mail (kind reset) is in Mailpit and the link works', async () => {
    const admin = await mfaAdmin();
    const user = await t.account('user', 'Rita Reset');
    expect((await requestReset(admin, user.userId)).status).toBe(200);

    await deliver(t.auth, user.userId);

    const mails = await resetMails(user.email);
    expect(mails).toHaveLength(1);
    expect(mails[0]?.text).toContain(`${APP_ORIGIN}${accountPaths.invitation}?token=`);
    expect(mails[0]?.text).toContain('&soort=reset');
    expect((await singleRow(user.userId)).sent_at).not.toBeNull();
    expect((await applyReset(resetTokenFrom(mails[0]?.text ?? ''))).status).toBe(200);
  });

  test('outbox/AC-39: an earlier reset link is invalid at once (before any worker round) and only the new one works', async () => {
    const admin = await mfaAdmin();
    const user = await t.account('user', 'Rita Reset');
    expect((await requestReset(admin, user.userId)).status).toBe(200);
    await deliver(t.auth, user.userId);
    const first = resetTokenFrom((await resetMails(user.email))[0]?.text ?? '');
    expect(await tokenCount(user.userId)).toBe(1);

    expect((await requestReset(admin, user.userId)).status).toBe(200);

    // The tokens are removed before the commit of the route, not only at the next mail.
    expect(await tokenCount(user.userId)).toBe(0);
    expect((await applyReset(first)).status).toBe(400);
    await deliver(t.auth, user.userId);
    const mails = await resetMails(user.email);
    expect(mails).toHaveLength(2);
    expect((await applyReset(resetTokenFrom(mails[0]?.text ?? ''))).status).toBe(200);
  });
});

describe('refusals leave nothing behind (outbox/AC-40)', () => {
  // Every refusal: no outbox row, no audit row and a planted reset token stays.
  async function expectUntouched(response: Response, targetId: string, planted: boolean): Promise<void> {
    expect(await outboxRows(t.migrator, targetId)).toHaveLength(0);
    expect(await auditActions(response.headers.get('x-request-id'), targetId)).toStrictEqual([]);
    if (planted) expect(await tokenCount(targetId)).toBe(1);
  }

  test('outbox/AC-40: NOT_FOUND for an unknown id', async () => {
    const admin = await mfaAdmin();

    const response = await requestReset(admin, 'does-not-exist');

    expect([response.status, await json(response)]).toMatchObject([404, { code: 'NOT_FOUND' }]);
    await expectUntouched(response, 'does-not-exist', false);
  });

  test('outbox/AC-40: ACCOUNT_INVITED for an invited account', async () => {
    const admin = await mfaAdmin();
    const invited = await t.call(admin.browser, INVITE, {
      name: 'Not Yet Active',
      email: uniqueEmail('reset-outbox-invited'),
      role: 'user',
    });
    const { id } = inviteContract.output.parse(await json(invited));
    const inviteRows = await outboxRows(t.migrator, id);
    await plantToken(id);

    const response = await requestReset(admin, id);

    expect([response.status, await json(response)]).toMatchObject([409, { code: 'ACCOUNT_INVITED' }]);
    // Only the invitation row of the inviting itself is there; no reset row and no audit row of this request.
    expect(await outboxRows(t.migrator, id)).toHaveLength(inviteRows.length);
    expect((await outboxRows(t.migrator, id)).map((row) => row.kind)).not.toContain(RESET_KIND);
    expect(await auditActions(response.headers.get('x-request-id'), id)).toStrictEqual([]);
    expect(await tokenCount(id)).toBe(1);
  });

  test('outbox/AC-40: ACCOUNT_BLOCKED for a blocked account', async () => {
    const admin = await mfaAdmin();
    const user = await t.account('user', 'Blocked');
    expect((await t.call(admin.browser, BLOCK(user.userId), {})).status).toBe(200);
    await plantToken(user.userId);

    const response = await requestReset(admin, user.userId);

    expect([response.status, await json(response)]).toMatchObject([409, { code: 'ACCOUNT_BLOCKED' }]);
    await expectUntouched(response, user.userId, true);
  });

  test('outbox/AC-40: ACCOUNT_DEACTIVATED for a deactivated account', async () => {
    const admin = await mfaAdmin();
    const user = await t.account('user', 'Deactivated');
    expect((await t.call(admin.browser, DEACTIVATE(user.userId), {})).status).toBe(200);
    await plantToken(user.userId);

    const response = await requestReset(admin, user.userId);

    expect([response.status, await json(response)]).toMatchObject([409, { code: 'ACCOUNT_DEACTIVATED' }]);
    await expectUntouched(response, user.userId, true);
  });

  test('outbox/AC-40: FORBIDDEN for a user (also with TOTP)', async () => {
    const target = await t.account('user', 'Target');
    const user = await t.account('user', 'Ordinary User');
    await t.enableTotp(user.browser);
    await plantToken(target.userId);

    const response = await requestReset(user, target.userId);

    expect([response.status, await json(response)]).toMatchObject([403, { code: 'FORBIDDEN' }]);
    await expectUntouched(response, target.userId, true);
  });

  test('outbox/AC-40: MFA_REQUIRED for an admin without MFA', async () => {
    const target = await t.account('user', 'Target');
    const withoutMfa = await t.account('admin', 'Without MFA');
    await plantToken(target.userId);

    const response = await requestReset(withoutMfa, target.userId);

    expect([response.status, await json(response)]).toMatchObject([403, { code: 'MFA_REQUIRED' }]);
    await expectUntouched(response, target.userId, true);
  });

  test.each([
    ['an extra field in the body', (id: string) => ({ route: RESET(id), body: { role: 'admin' } })],
    ['an id of more than 200 characters', () => ({ route: RESET('x'.repeat(201)), body: {} })],
  ])('outbox/AC-40: VALIDATION for %s', async (_case, build) => {
    const admin = await mfaAdmin();
    const target = await t.account('user', 'Target');
    await plantToken(target.userId);
    const { route, body } = build(target.userId);

    const response = await t.call(admin.browser, route, body);

    expect([response.status, await json(response)]).toMatchObject([400, { code: 'VALIDATION' }]);
    await expectUntouched(response, target.userId, true);
  });
});

describe('account no longer active at sending (outbox/AC-41)', () => {
  async function expectDefinitiveFailure(userId: string, email: string, mailsBefore: number): Promise<void> {
    const row = await singleRow(userId);
    // OV-15 (recommendation): NOT_FOUND also for an existing but not active account.
    expect(row).toMatchObject({ last_error: 'NOT_FOUND', sent_at: null, recipient: null, attempts: 1 });
    expect(row.failed_at).not.toBeNull();
    expect(await mailCountNow(email)).toBe(mailsBefore);
    expect(await tokenCount(userId)).toBe(0);
    // No new attempt.
    await round(t.auth);
    expect((await singleRow(userId)).attempts).toBe(1);
  }

  test.each([
    ['blocked', BLOCK],
    ['deactivated', DEACTIVATE],
  ])(
    'outbox/AC-41: an account that becomes %s between request and sending: no mail, no token, failed_at with NOT_FOUND',
    async (_state, makeRoute) => {
      const admin = await mfaAdmin();
      const user = await t.account('user', 'Rita Reset');
      expect((await requestReset(admin, user.userId)).status).toBe(200);
      expect((await t.call(admin.browser, makeRoute(user.userId), {})).status).toBe(200);
      const before = await mailCountNow(user.email);

      await deliver(t.auth, user.userId);

      await expectDefinitiveFailure(user.userId, user.email, before);
    },
  );

  test('outbox/AC-41: an account that does not exist (any more): sendCoreMail gives AccountNotFoundError and sends nothing', async () => {
    const error = await rejection(sendCoreMail(t.auth, { kind: RESET_KIND, userId: 'does-not-exist' }));

    expect(error).toBeInstanceOf(AccountNotFoundError);
  });

  test('outbox/AC-41: an account that disappears during sending: no mail and no token row', async () => {
    const admin = await mfaAdmin();
    const user = await t.account('user', 'Rita Reset');
    expect((await requestReset(admin, user.userId)).status).toBe(200);
    const before = await mailCountNow(user.email);
    const deleteThenSend = async (mail: { kind: string; userId: string }) => {
      await t.migrator.query('delete from better_auth."user" where id = $1', [mail.userId]);
      await sendCoreMail(t.auth, mail);
    };

    await runMailRound(deleteThenSend, { withJob, log });

    expect(await mailCountNow(user.email)).toBe(before);
    expect(await tokenCount(user.userId)).toBe(0);
  });

  test('outbox/AC-41: a core.password_reset row for an invited account never sends an invitation', async () => {
    const userId = await seedAccount(t.migrator, 'reset-outbox-invited'); // without credential
    const email = await emailOf(userId);
    await seedRow(t.migrator, userId, { kind: RESET_KIND });

    await deliver(t.auth, userId);

    await expectDefinitiveFailure(userId, email, 0);
    expect(await mailsTo(email)).toStrictEqual([]);
  });
});

describe('TTL and a double request (outbox/AC-42)', () => {
  test('outbox/AC-42: the token row expires at the latest RESET_LINK_TTL_SECONDS after sending', async () => {
    // The TTL is in limits.ts; the value itself is 1 hour (accounts/AC-16).
    const ttl: unknown = Reflect.get(limits, 'RESET_LINK_TTL_SECONDS');
    expect(ttl).toBe(3600);
    const admin = await mfaAdmin();
    const user = await t.account('user', 'Rita Reset');
    expect((await requestReset(admin, user.userId)).status).toBe(200);

    await deliver(t.auth, user.userId);

    const token = resetTokenFrom((await resetMails(user.email))[0]?.text ?? '');
    expect(await expiresWithin(token, Number(ttl))).toBe(true);
  });

  test('outbox/AC-42: two reset links while the first row waits give one row and one mail', async () => {
    const admin = await mfaAdmin();
    const user = await t.account('user', 'Rita Reset');

    expect((await requestReset(admin, user.userId)).status).toBe(200);
    expect((await requestReset(admin, user.userId)).status).toBe(200);

    expect(await outboxRows(t.migrator, user.userId)).toHaveLength(1);
    await deliver(t.auth, user.userId);
    expect(await resetMails(user.email)).toHaveLength(1);
  });
});

describe('SMTP outage and recovery (outbox/AC-43)', () => {
  test('outbox/AC-43: with SMTP unreachable the route succeeds; SMTP_ERROR with backoff, without address, link or server text in row or log; after recovery the mail is sent', async () => {
    const admin = await mfaAdmin();
    const user = await t.account('user', 'Rita Reset');
    const response = await requestReset(admin, user.userId);
    expect(response.status).toBe(200);
    const before = await mailCountNow(user.email, RESET_SUBJECT);

    await round(smtpDown());

    const failed = await singleRow(user.userId);
    expect(failed).toMatchObject({ last_error: 'SMTP_ERROR', sent_at: null, failed_at: null, attempts: 1 });
    const backoff = MAIL_BACKOFF_SECONDS[0] ?? 0;
    expect(failed.send_in).toBeGreaterThan(backoff - 10);
    expect(failed.send_in).toBeLessThanOrEqual(backoff);
    expect(await mailCountNow(user.email, RESET_SUBJECT)).toBe(before);
    const stored = JSON.stringify(
      (await t.migrator.query('select to_jsonb(m) as row from app.mail_outbox m where user_id = $1', [user.userId]))
        .rows,
    );
    const text = `${stored}\n${logged.join('\n')}\n${jobLogged.join('\n')}`;
    for (const secret of [user.email, accountPaths.invitation, 'soort=reset', 'ECONNREFUSED', '127.0.0.1']) {
      expect(text).not.toContain(secret);
    }

    await setSendAfter(t.migrator, failed.id, -1);
    await deliver(t.auth, user.userId);

    expect((await singleRow(user.userId)).sent_at).not.toBeNull();
    const mails = await resetMails(user.email);
    expect(mails).toHaveLength(before + 1);
    expect((await applyReset(resetTokenFrom(mails[0]?.text ?? ''))).status).toBe(200);
  });
});
