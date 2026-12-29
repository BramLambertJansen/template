import { sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { accountContracts, accountMailTexts, accountPaths } from '../../src/shared/account.ts';
import { APP_NAME } from '../../src/shared/app.ts';
import { createInvitationMail } from '../../src/core/api/account/invitation-mail.ts';
import {
  AccountNotFoundError,
  createAuth,
  inviteUser,
  sendCoreMail,
  type Auth,
  type Invitation,
} from '../../src/core/api/auth/index.ts';
import { testPasswordHashing } from '../../src/core/api/auth/testing.ts';
import { createPool, createWithJob } from '../../src/core/api/db/testing.ts';
import type { WithJob } from '../../src/core/api/db/types.ts';
import { startJobs, type JobLog } from '../../src/core/api/jobs/index.ts';
import { createSmtpMailer } from '../../src/core/api/mail/smtp.ts';
import { MAIL_BACKOFF_SECONDS, MAIL_MAX_ATTEMPTS } from '../../src/core/shared/limits.ts';
import {
  APP_ORIGIN,
  Browser,
  latestMailTo,
  required,
  tokenFrom,
  uniqueEmail,
  invitationGreeting,
} from '../auth/harness.ts';
import { rejection, actorOf, outboxRows, seedRow, setLease, setSendAfter } from '../jobs/mail-harness.ts';
import {
  closeMailWorkerHarness,
  deliverQueued,
  mailOnlyJobs,
  quiesceOutbox,
  runMailRound,
  type MailSource,
} from '../jobs/mail-worker-harness.ts';
import { gate } from '../jobs/harness.ts';
import { createAccountTestApp, json, mailCountNow, mailsTo, NEW_PASSWORD } from './account-harness.ts';

const { inviteContract } = accountContracts;
const invitationMail = createInvitationMail({ appName: APP_NAME, texts: accountMailTexts });

// The mail outbox from inviting to sending (spec mail-outbox, part B: outbox/AC-15 to AC-26, AC-34 and AC-38), against
// the real stack: route, Better Auth, `core.mail` from coreJobs as app_jobs, Mailpit and the database (`pnpm test:db`,
// R-TEST-01). An invitation only puts a row in the outbox; the worker (one round via runJobsOnce, see
// test/jobs/mail-worker-harness.ts) makes the link and sends the mail. SMTP outage is a real unreachable SMTP URL. Only
// where the spec prescribes it is the sending simulated: AC-38 (a rejection with the address in the text, via the
// `sendInvitation` of its own Better Auth).
const t = createAccountTestApp();
const jobsPool = createPool(required('JOBS_DATABASE_URL'), { applicationName: 'mail-outbox-test', max: 6 });
const withJob = createWithJob(jobsPool);
const extraAuths: Auth[] = [];

// Better Auth with its own mail function for the invitation: the only place where the sending comes from the test.
function authWith(sendInvitation: (invitation: Invitation) => Promise<void>): Auth {
  const auth = createAuth({
    origin: APP_ORIGIN,
    secret: required('AUTH_SECRET'),
    databaseUrl: required('AUTH_DATABASE_URL'),
    clientIpHeader: required('CLIENT_IP_HEADER'),
    paths: accountPaths,
    sendInvitation,
    passwordHashing: testPasswordHashing,
    // This Better Auth only sends mail and handles no sign-in, so the policy is never asked.
    loginRequiresMfa: () => Promise.resolve(false),
  });
  extraAuths.push(auth);
  return auth;
}

// SMTP unreachable: port 1 refuses the connection.
const unreachable = createSmtpMailer('smtp://127.0.0.1:1', 'no-reply@template.test', { requireTls: false });
const smtpDown = (): Auth => authWith((invitation) => unreachable(invitationMail(invitation)));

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

// The log of the worker: the runner passes config.log as deps.log to core.mail (spec mail-outbox, part B).
let jobLogged: string[] = [];
const log: JobLog = (line) => {
  jobLogged.push(JSON.stringify(line));
};
// What goes to the console: the log of Better Auth.
let logged: string[] = [];
// Rows of earlier tests stay and can go first in the claim: every test starts with an empty queue (outbox/AC-16, AC-34,
// AC-25 and AC-38 run one round and count on it touching their own row).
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

const INVITE = 'POST /api/accounts/invite';
const reinviteOf = (id: string) => `POST /api/accounts/${id}/reinvite`;

async function mfaAdmin() {
  const admin = await t.account('admin', 'Admin');
  await t.enableTotp(admin.browser);
  return admin;
}
type Admin = Awaited<ReturnType<typeof mfaAdmin>>;

async function invite(admin: Admin, email: string): Promise<{ id: string; response: Response }> {
  const response = await t.call(admin.browser, INVITE, { name: 'Nieuwe Collega', email, role: 'user' });
  expect(response.status).toBe(200);
  return { id: inviteContract.output.parse(await json(response.clone())).id, response };
}

// One round of the worker with a sending via this Better Auth (the real path: sendCoreMail), and its own withJob.
const round = (auth: Auth) => runMailRound(auth, { withJob, log });
const deliver = (source: MailSource, userId: string) => deliverQueued(source, userId, { withJob, log });

async function singleRow(userId: string) {
  const rows = await outboxRows(t.migrator, userId);
  expect(rows).toHaveLength(1);
  const [row] = rows;
  if (row === undefined) throw new Error('no row');
  return row;
}

// The audit rows of a request for a target (only app_definer may read them, like in review-transactions).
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

// The invitation status as the account list reads it (app.accounts.invitation, part A), as admin with MFA.
async function invitationStatus(admin: Admin, userId: string): Promise<string | null> {
  const result = await t.withUser(actorOf(admin.userId, 'mfa'), (tx) =>
    tx.execute(sql`select invitation from app.accounts where id = ${userId}`),
  );
  return z.array(z.object({ invitation: z.string().nullable() })).parse(result.rows)[0]?.invitation ?? null;
}

async function outboxCount(): Promise<number> {
  const { rows } = await t.migrator.query('select count(*)::int as n from app.mail_outbox');
  return z.array(z.object({ n: z.number() })).parse(rows)[0]?.n ?? -1;
}

const usePassword = (token: string) =>
  new Browser(t.app).post('/api/auth/reset-password', { token, newPassword: NEW_PASSWORD });

describe('inviting via the outbox (outbox/AC-15)', () => {
  test('outbox/AC-15: the route gives 200 without a mail; there is one core.invitation row and the audit row from the same commit', async () => {
    const admin = await mfaAdmin();
    const email = uniqueEmail('outbox-invite');

    const { id, response } = await invite(admin, email);

    expect(await mailCountNow(email)).toBe(0);
    const row = await singleRow(id);
    expect(row).toMatchObject({
      kind: 'core.invitation',
      recipient: null,
      attempts: 0,
      sent_at: null,
      failed_at: null,
    });
    expect(await auditActions(response.headers.get('x-request-id'), id)).toContain('core.account.invite');
  });

  test('outbox/AC-15: after one round of core.mail there is one invitation in Mailpit and the link is valid', async () => {
    const admin = await mfaAdmin();
    const email = uniqueEmail('outbox-delivered');
    const { id } = await invite(admin, email);

    await deliver(t.auth, id);

    expect(await mailCountNow(email)).toBe(1);
    const mail = await latestMailTo(email);
    expect(mail.text).toContain(invitationGreeting('Nieuwe Collega'));
    const row = await singleRow(id);
    expect(row.sent_at).not.toBeNull();
    expect(row.recipient).toBeNull();
    expect((await usePassword(tokenFrom(mail.text))).status).toBe(200);
  });
});

describe('SMTP outage and recovery (outbox/AC-16, outbox/AC-17)', () => {
  test('outbox/AC-16: with SMTP unreachable inviting succeeds; after a round SMTP_ERROR, no sent_at and send_after 60 s later; after recovery it is sent', async () => {
    const admin = await mfaAdmin();
    const email = uniqueEmail('outbox-smtp-down');
    const { id } = await invite(admin, email);

    await round(smtpDown());

    const failed = await singleRow(id);
    expect(failed).toMatchObject({ last_error: 'SMTP_ERROR', sent_at: null, failed_at: null, attempts: 1 });
    const backoff = MAIL_BACKOFF_SECONDS[0] ?? 0;
    expect(failed.send_in).toBeGreaterThan(backoff - 10);
    expect(failed.send_in).toBeLessThanOrEqual(backoff);
    expect(await mailCountNow(email)).toBe(0);

    await setSendAfter(t.migrator, failed.id, -1);
    await deliver(t.auth, id);

    expect((await singleRow(id)).sent_at).not.toBeNull();
    expect(await mailCountNow(email)).toBe(1);
  });

  test('outbox/AC-17: after MAIL_MAX_ATTEMPTS failed attempts failed_at is set, recipient is empty and app.accounts shows failed; inviting again puts a new row that does get sent', async () => {
    const admin = await mfaAdmin();
    const email = uniqueEmail('outbox-five');
    const { id } = await invite(admin, email);
    const down = smtpDown();

    for (let attempt = 1; attempt <= MAIL_MAX_ATTEMPTS; attempt += 1) {
      const before = await singleRow(id);
      await setSendAfter(t.migrator, before.id, -1);
      await round(down);
    }

    const failed = await singleRow(id);
    expect(failed.failed_at).not.toBeNull();
    expect(failed).toMatchObject({
      recipient: null,
      sent_at: null,
      last_error: 'SMTP_ERROR',
      attempts: MAIL_MAX_ATTEMPTS,
    });
    expect(await invitationStatus(admin, id)).toBe('failed');
    // No sixth attempt, not even after another round.
    await round(down);
    expect((await singleRow(id)).attempts).toBe(MAIL_MAX_ATTEMPTS);

    expect((await t.call(admin.browser, reinviteOf(id), {})).status).toBe(200);
    const rows = await outboxRows(t.migrator, id);
    expect(rows).toHaveLength(2);
    await deliver(t.auth, id);
    expect(await mailCountNow(email)).toBe(1);
    expect(await invitationStatus(admin, id)).toBe('sent');
  }, 30_000);
});

// Sent twice: first an attempt whose marking fails (the database is briefly gone), then the next round. Both mails have
// arrived; only the last link works.
async function deliverTwice(userId: string, email: string): Promise<void> {
  const markFails: WithJob = (job, work, options) =>
    options?.wait === true ? Promise.reject(new Error('database briefly gone')) : withJob(job, work, options);
  await runMailRound(t.auth, { withJob: markFails, log });
  expect(await mailCountNow(email)).toBe(1);
  const crashed = await singleRow(userId);
  expect(crashed.sent_at).toBeNull();
  expect(crashed.lease_in).not.toBeNull();
  await setLease(t.migrator, crashed.id, -1);
  await deliver(t.auth, userId);
  expect(await mailCountNow(email)).toBe(2);
}

describe('crash after claiming and double sending (outbox/AC-18, outbox/AC-19)', () => {
  test('outbox/AC-18: a worker that stops between claim and marking (sending succeeds, marking does not): after the lease expires a next round claims the row again (two mails, never zero)', async () => {
    const admin = await mfaAdmin();
    const email = uniqueEmail('outbox-crash');
    const { id } = await invite(admin, email);

    await deliverTwice(id, email);

    const row = await singleRow(id);
    expect(row.sent_at).not.toBeNull();
    expect(row.attempts).toBe(2);
  });

  test('outbox/AC-19: on a double sending only the link from the newest mail works; the older one gives a 400', async () => {
    const admin = await mfaAdmin();
    const email = uniqueEmail('outbox-double');
    const { id } = await invite(admin, email);
    await deliverTwice(id, email);

    const [newest, oldest] = await mailsTo(email);
    const newestToken = tokenFrom(newest?.text ?? '');
    const oldestToken = tokenFrom(oldest?.text ?? '');
    expect(newestToken).not.toBe(oldestToken);

    expect((await usePassword(oldestToken)).status).toBe(400);
    expect((await usePassword(newestToken)).status).toBe(200);
  });
});

describe('two runners at the same time (outbox/AC-20)', () => {
  test('outbox/AC-20: two startJobs on the same database: each row is claimed and marked once, and one mail goes per row', async () => {
    await quiesceOutbox();
    const users = await Promise.all(
      [1, 2, 3, 4, 5, 6].map(async (n) => {
        const email = uniqueEmail(`outbox-runners-${String(n)}`);
        const { userId } = await inviteUser(t.auth, { name: `Runner ${String(n)}`, email });
        await seedRow(t.migrator, userId);
        return { userId, email };
      }),
    );
    const poolB = createPool(required('JOBS_DATABASE_URL'), { applicationName: 'mail-outbox-runner-b', max: 4 });
    const send = (mail: { kind: string; userId: string }) => sendCoreMail(t.auth, mail);
    const config = (job: WithJob) => ({ core: mailOnlyJobs(send), app: [], withJob: job, log });
    const runnerA = startJobs(config(withJob));
    const runnerB = startJobs(config(createWithJob(poolB)));
    try {
      await expect
        .poll(
          async () =>
            (
              await Promise.all(
                users.map(async ({ userId }) => (await outboxRows(t.migrator, userId))[0]?.sent_at ?? null),
              )
            ).every((sent) => sent !== null),
          { timeout: 20_000, interval: 200 },
        )
        .toBe(true);
    } finally {
      await Promise.all([runnerA.stop(), runnerB.stop()]);
      await poolB.end();
    }

    for (const { userId, email } of users) {
      const row = await singleRow(userId);
      expect(row).toMatchObject({ attempts: 1, failed_at: null, recipient: null });
      expect(await mailCountNow(email)).toBe(1);
    }
  }, 40_000);
});

describe('inviting again (outbox/AC-21, outbox/AC-22, outbox/AC-34)', () => {
  test('outbox/AC-21: the previous link is invalid at once and a new row comes; the mail follows after the worker', async () => {
    const admin = await mfaAdmin();
    const email = uniqueEmail('outbox-reinvite');
    const { id } = await invite(admin, email);
    await deliver(t.auth, id);
    const oldToken = tokenFrom((await latestMailTo(email)).text);

    const response = await t.call(admin.browser, reinviteOf(id), {});

    expect([response.status, await json(response)]).toStrictEqual([200, null]);
    // Before any worker round: the old link is already dead (the tokens are removed before the commit).
    expect((await usePassword(oldToken)).status).toBe(400);
    expect(await outboxRows(t.migrator, id)).toHaveLength(2);
    expect(await auditActions(response.headers.get('x-request-id'), id)).toContain('core.account.reinvite');
    await deliver(t.auth, id);
    expect(await mailCountNow(email)).toBe(2);
    expect((await usePassword(tokenFrom((await latestMailTo(email)).text))).status).toBe(200);
  });

  test('outbox/AC-21: inviting again while the first row waits reuses that row (outbox/AC-7): one row, one mail', async () => {
    const admin = await mfaAdmin();
    const email = uniqueEmail('outbox-reinvite-waiting');
    const { id } = await invite(admin, email);

    expect((await t.call(admin.browser, reinviteOf(id), {})).status).toBe(200);
    expect((await t.call(admin.browser, reinviteOf(id), {})).status).toBe(200);

    expect(await outboxRows(t.migrator, id)).toHaveLength(1);
    await deliver(t.auth, id);
    expect(await mailCountNow(email)).toBe(1);
  });

  test('outbox/AC-21: NOT_FOUND and ALREADY_ACTIVE leave no row and no audit row behind', async () => {
    const admin = await mfaAdmin();
    const active = await t.account('user');
    const before = await outboxCount();

    const unknown = await t.call(admin.browser, reinviteOf('does-not-exist'), {});
    const alreadyActive = await t.call(admin.browser, reinviteOf(active.userId), {});

    expect([unknown.status, await json(unknown)]).toMatchObject([404, { code: 'NOT_FOUND' }]);
    expect([alreadyActive.status, await json(alreadyActive)]).toMatchObject([409, { code: 'ALREADY_ACTIVE' }]);
    expect(await outboxCount()).toBe(before);
    expect(await outboxRows(t.migrator, active.userId)).toHaveLength(0);
    expect(await auditActions(unknown.headers.get('x-request-id'), 'does-not-exist')).toStrictEqual([]);
    expect(await auditActions(alreadyActive.headers.get('x-request-id'), active.userId)).toStrictEqual([]);
  });

  test('outbox/AC-22: inviting again during sending: R becomes sent, R2 is sent afterwards, the list shows queued and then sent, and the link from the mail of R2 works', async () => {
    const admin = await mfaAdmin();
    const email = uniqueEmail('outbox-during-send');
    const { id } = await invite(admin, email);
    const linkMade = gate();
    const release = gate();
    let calls = 0;
    // The sending of R: the link is made and the mail has gone, but the worker marks only when the test allows it.
    const slowFirst = async (mail: { kind: string; userId: string }) => {
      calls += 1;
      await sendCoreMail(t.auth, mail);
      if (calls === 1) {
        linkMade.open();
        await release.opened;
      }
    };

    const roundOfR = runMailRound(slowFirst, { withJob, log });
    await linkMade.opened;
    const firstToken = tokenFrom((await latestMailTo(email)).text);
    expect(await invitationStatus(admin, id)).toBe('queued');

    const reinvite = await t.call(admin.browser, reinviteOf(id), {});
    expect(reinvite.status).toBe(200);
    expect((await usePassword(firstToken)).status).toBe(400);
    // R is claimed and does not count as waiting: a new row R2 comes.
    expect(await outboxRows(t.migrator, id)).toHaveLength(2);
    expect(await invitationStatus(admin, id)).toBe('queued');

    release.open();
    await roundOfR;
    await deliver(slowFirst, id);

    const [first, second] = await outboxRows(t.migrator, id);
    expect(first?.sent_at).not.toBeNull();
    expect(first?.attempts).toBe(1);
    expect(second?.sent_at).not.toBeNull();
    expect(await invitationStatus(admin, id)).toBe('sent');
    const lastToken = tokenFrom((await latestMailTo(email)).text);
    expect(lastToken).not.toBe(firstToken);
    expect((await usePassword(lastToken)).status).toBe(200);
  }, 30_000);

  test('outbox/AC-34: inviting again during backoff: no second row, the row is sent in the very next round (not only after the backoff) and the link works', async () => {
    const admin = await mfaAdmin();
    const email = uniqueEmail('outbox-backoff-reinvite');
    const { id } = await invite(admin, email);
    await round(smtpDown());
    const inBackoff = await singleRow(id);
    expect(inBackoff).toMatchObject({ last_error: 'SMTP_ERROR', attempts: 1 });
    expect(inBackoff.send_in).toBeGreaterThan(30);

    expect((await t.call(admin.browser, reinviteOf(id), {})).status).toBe(200);

    const afterReinvite = await singleRow(id);
    expect(afterReinvite.attempts).toBe(1);
    expect(afterReinvite.send_in).toBeLessThan(5);
    await deliver(t.auth, id);
    expect((await singleRow(id)).sent_at).not.toBeNull();
    expect(await mailCountNow(email)).toBe(1);
    expect((await usePassword(tokenFrom((await latestMailTo(email)).text))).status).toBe(200);
  });
});

describe('transaction of the route fails (outbox/AC-23)', () => {
  test('outbox/AC-23: if the route fails after creating the account (audit row), there is no row, no mail and no account', async () => {
    const admin = await mfaAdmin();
    const email = uniqueEmail('outbox-rollback');
    const before = await outboxCount();
    const lock = await t.migrator.connect();
    try {
      await lock.query('begin');
      await lock.query('lock table app.audit_log in access exclusive mode');
      const response = await t.call(admin.browser, INVITE, { name: 'Rollback', email, role: 'user' });
      expect(response.status).toBe(500);
    } finally {
      await lock.query('rollback');
      lock.release();
    }

    await expect
      .poll(async () => (await t.authDb.query('select 1 from "user" where email = $1', [email])).rows.length)
      .toBe(0);
    expect(await outboxCount()).toBe(before);
    await round(t.auth);
    expect(await mailCountNow(email)).toBe(0);
  }, 30_000);
});

describe('row for an account that is active or gone in the meantime (outbox/AC-24)', () => {
  test('outbox/AC-24: a row for an active account: no mail, failed_at with ALREADY_ACTIVE, no new attempt', async () => {
    const active = await t.account('user');
    const rowId = await seedRow(t.migrator, active.userId);
    const before = await mailCountNow(active.email);

    await deliver(t.auth, active.userId);
    await round(t.auth);

    const row = await singleRow(active.userId);
    expect(row.id).toBe(rowId);
    expect(row).toMatchObject({ last_error: 'ALREADY_ACTIVE', sent_at: null, recipient: null, attempts: 1 });
    expect(row.failed_at).not.toBeNull();
    expect(await mailCountNow(active.email)).toBe(before);
  });

  test('outbox/AC-24: an account that does not exist (any more): sendCoreMail gives AccountNotFoundError and sends nothing', async () => {
    const error = await rejection(sendCoreMail(t.auth, { kind: 'core.invitation', userId: 'does-not-exist' }));

    expect(error).toBeInstanceOf(AccountNotFoundError);
  });

  test('outbox/AC-24: an account that disappears during sending: no mail, the cascade takes the row along and marking does nothing (lease_lost)', async () => {
    const admin = await mfaAdmin();
    const email = uniqueEmail('outbox-vanishes');
    const { id } = await invite(admin, email);
    const deleteThenSend = async (mail: { kind: string; userId: string }) => {
      await t.migrator.query('delete from better_auth."user" where id = $1', [mail.userId]);
      await sendCoreMail(t.auth, mail);
    };

    await runMailRound(deleteThenSend, { withJob, log });

    expect(await outboxRows(t.migrator, id)).toHaveLength(0);
    expect(await mailCountNow(email)).toBe(0);
    expect(jobLogged.join('\n')).toContain('lease_lost');
  });
});

describe('no personal data in row or log (outbox/AC-25, outbox/AC-38)', () => {
  test('outbox/AC-25: after inviting, an SMTP error and a successful sending, address, link and token are not in the row or the log', async () => {
    const admin = await mfaAdmin();
    const email = uniqueEmail('outbox-pii');
    const { id } = await invite(admin, email);

    await round(smtpDown());
    const failed = await singleRow(id);
    await setSendAfter(t.migrator, failed.id, -1);
    await deliver(t.auth, id);
    const token = tokenFrom((await latestMailTo(email)).text);

    const stored = JSON.stringify(
      (await t.migrator.query('select to_jsonb(m) as row from app.mail_outbox m where user_id = $1', [id])).rows,
    );
    const text = `${stored}\n${logged.join('\n')}\n${jobLogged.join('\n')}`;
    for (const secret of [email, token, accountPaths.invitation, 'ECONNREFUSED', '127.0.0.1']) {
      expect(text).not.toContain(secret);
    }
  });

  test('outbox/AC-38: an SMTP rejection with the address in the text gives SMTP_ERROR; no log holds address, link, token or server text and Better Auth logs no "Failed to run background task"', async () => {
    const admin = await mfaAdmin();
    const email = uniqueEmail('outbox-reject');
    const { id } = await invite(admin, email);
    const rejecting = authWith(() => Promise.reject(new Error(`550 <${email}>: rejected, relay denied`)));

    await round(rejecting);

    const row = await singleRow(id);
    expect(row).toMatchObject({ last_error: 'SMTP_ERROR', sent_at: null, failed_at: null, attempts: 1 });
    const output = `${logged.join('\n')}\n${jobLogged.join('\n')}`;
    for (const secret of [
      email,
      'rejected',
      'relay denied',
      '550 <',
      accountPaths.invitation,
      'Failed to run background task',
    ]) {
      expect(output).not.toContain(secret);
    }
    expect(
      JSON.stringify(
        (await t.migrator.query('select to_jsonb(m) as row from app.mail_outbox m where id = $1', [row.id])).rows,
      ),
    ).not.toContain(email);
  });
});

describe('forbidden roles (outbox/AC-26)', () => {
  test('outbox/AC-26: user on invite and reinvite: FORBIDDEN, no row', async () => {
    const user = await t.account('user');
    const admin = await mfaAdmin();
    const { id } = await invite(admin, uniqueEmail('outbox-forbidden'));
    const before = await outboxCount();

    const invited = await t.call(user.browser, INVITE, { name: 'X', email: uniqueEmail('outbox-user'), role: 'user' });
    const reinvited = await t.call(user.browser, reinviteOf(id), {});

    expect([invited.status, await json(invited)]).toMatchObject([403, { code: 'FORBIDDEN' }]);
    expect([reinvited.status, await json(reinvited)]).toMatchObject([403, { code: 'FORBIDDEN' }]);
    expect(await outboxCount()).toBe(before);
  });

  test('outbox/AC-26: admin without MFA on invite and reinvite: MFA_REQUIRED, no row', async () => {
    const withoutMfa = await t.account('admin');
    const admin = await mfaAdmin();
    const { id } = await invite(admin, uniqueEmail('outbox-no-mfa'));
    const before = await outboxCount();

    const invited = await t.call(withoutMfa.browser, INVITE, {
      name: 'X',
      email: uniqueEmail('outbox-nomfa'),
      role: 'user',
    });
    const reinvited = await t.call(withoutMfa.browser, reinviteOf(id), {});

    expect([invited.status, await json(invited)]).toMatchObject([403, { code: 'MFA_REQUIRED' }]);
    expect([reinvited.status, await json(reinvited)]).toMatchObject([403, { code: 'MFA_REQUIRED' }]);
    expect(await outboxCount()).toBe(before);
  });
});
