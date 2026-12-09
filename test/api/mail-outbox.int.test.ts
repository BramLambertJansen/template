import { sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { inviteContract } from '../../src/shared/contracts/accounts.ts';
import { invitationMail } from '../../src/api/mail/invitation.ts';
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
import { APP_ORIGIN, Browser, latestMailTo, required, tokenFrom, uniqueEmail } from '../auth/harness.ts';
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
    sendInvitation,
    passwordHashing: testPasswordHashing,
  });
  extraAuths.push(auth);
  return auth;
}

// SMTP unreachable: port 1 refuses the connection.
const unreachable = createSmtpMailer('smtp://127.0.0.1:1', 'no-reply@template.test');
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
  const admin = await t.account('admin', 'Beheerder');
  await t.enableTotp(admin.browser);
  return admin;
}
type Admin = Awaited<ReturnType<typeof mfaAdmin>>;

async function invite(admin: Admin, email: string): Promise<{ id: string; response: Response }> {
  const response = await t.call(admin.browser, INVITE, { naam: 'Nieuwe Collega', email, rol: 'user' });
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
  if (row === undefined) throw new Error('geen rij');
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

describe('uitnodigen via de outbox (outbox/AC-15)', () => {
  test('outbox/AC-15: de route geeft 200 zonder mail; er staat één core.invitation-rij en de auditregel uit dezelfde commit', async () => {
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

  test('outbox/AC-15: na één ronde van core.mail staat er één uitnodiging in Mailpit en de link is geldig', async () => {
    const admin = await mfaAdmin();
    const email = uniqueEmail('outbox-delivered');
    const { id } = await invite(admin, email);

    await deliver(t.auth, id);

    expect(await mailCountNow(email)).toBe(1);
    const mail = await latestMailTo(email);
    expect(mail.text).toContain('Hallo Nieuwe Collega,');
    const row = await singleRow(id);
    expect(row.sent_at).not.toBeNull();
    expect(row.recipient).toBeNull();
    expect((await usePassword(tokenFrom(mail.text))).status).toBe(200);
  });
});

describe('SMTP-uitval en herstel (outbox/AC-16, outbox/AC-17)', () => {
  test('outbox/AC-16: met SMTP onbereikbaar slaagt uitnodigen; na een ronde SMTP_ERROR, geen sent_at en send_after 60 s later; na herstel wordt hij verstuurd', async () => {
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

  test('outbox/AC-17: na MAIL_MAX_ATTEMPTS mislukte pogingen staat failed_at, is recipient leeg en toont app.accounts failed; opnieuw uitnodigen zet een nieuwe rij die wel verstuurd wordt', async () => {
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
    options?.wait === true ? Promise.reject(new Error('database even weg')) : withJob(job, work, options);
  await runMailRound(t.auth, { withJob: markFails, log });
  expect(await mailCountNow(email)).toBe(1);
  const crashed = await singleRow(userId);
  expect(crashed.sent_at).toBeNull();
  expect(crashed.lease_in).not.toBeNull();
  await setLease(t.migrator, crashed.id, -1);
  await deliver(t.auth, userId);
  expect(await mailCountNow(email)).toBe(2);
}

describe('crash na claimen en dubbele verzending (outbox/AC-18, outbox/AC-19)', () => {
  test('outbox/AC-18: een worker die tussen claim en markeren stopt (versturen lukt, markeren niet): na het verlopen van de lease claimt een volgende ronde de rij opnieuw (twee mails, nooit nul)', async () => {
    const admin = await mfaAdmin();
    const email = uniqueEmail('outbox-crash');
    const { id } = await invite(admin, email);

    await deliverTwice(id, email);

    const row = await singleRow(id);
    expect(row.sent_at).not.toBeNull();
    expect(row.attempts).toBe(2);
  });

  test('outbox/AC-19: bij een dubbele verzending werkt alleen de link uit de nieuwste mail; de oudere geeft een 400', async () => {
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

describe('twee runners tegelijk (outbox/AC-20)', () => {
  test('outbox/AC-20: twee startJobs op dezelfde database: elke rij wordt één keer geclaimd en gemarkeerd, en er gaat per rij één mail', async () => {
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

describe('opnieuw uitnodigen (outbox/AC-21, outbox/AC-22, outbox/AC-34)', () => {
  test('outbox/AC-21: de vorige link is direct ongeldig en er komt een nieuwe rij; de mail volgt na de worker', async () => {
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

  test('outbox/AC-21: opnieuw uitnodigen terwijl de eerste rij wacht hergebruikt die rij (outbox/AC-7): één rij, één mail', async () => {
    const admin = await mfaAdmin();
    const email = uniqueEmail('outbox-reinvite-waiting');
    const { id } = await invite(admin, email);

    expect((await t.call(admin.browser, reinviteOf(id), {})).status).toBe(200);
    expect((await t.call(admin.browser, reinviteOf(id), {})).status).toBe(200);

    expect(await outboxRows(t.migrator, id)).toHaveLength(1);
    await deliver(t.auth, id);
    expect(await mailCountNow(email)).toBe(1);
  });

  test('outbox/AC-21: NOT_FOUND en ALREADY_ACTIVE laten geen rij en geen auditregel achter', async () => {
    const admin = await mfaAdmin();
    const active = await t.account('user');
    const before = await outboxCount();

    const unknown = await t.call(admin.browser, reinviteOf('bestaat-niet'), {});
    const alreadyActive = await t.call(admin.browser, reinviteOf(active.userId), {});

    expect([unknown.status, await json(unknown)]).toMatchObject([404, { code: 'NOT_FOUND' }]);
    expect([alreadyActive.status, await json(alreadyActive)]).toMatchObject([409, { code: 'ALREADY_ACTIVE' }]);
    expect(await outboxCount()).toBe(before);
    expect(await outboxRows(t.migrator, active.userId)).toHaveLength(0);
    expect(await auditActions(unknown.headers.get('x-request-id'), 'bestaat-niet')).toStrictEqual([]);
    expect(await auditActions(alreadyActive.headers.get('x-request-id'), active.userId)).toStrictEqual([]);
  });

  test('outbox/AC-22: opnieuw uitnodigen tijdens verzenden: R wordt sent, R2 wordt daarna verstuurd, de lijst toont wachtrij en daarna verstuurd, en de link uit de mail van R2 werkt', async () => {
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

  test('outbox/AC-34: opnieuw uitnodigen tijdens backoff: geen tweede rij, de rij wordt bij de eerstvolgende ronde verstuurd (niet pas na de backoff) en de link werkt', async () => {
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

describe('transactie van de route faalt (outbox/AC-23)', () => {
  test('outbox/AC-23: faalt de route na het aanmaken van het account (auditregel), dan is er geen rij, geen mail en geen account', async () => {
    const admin = await mfaAdmin();
    const email = uniqueEmail('outbox-rollback');
    const before = await outboxCount();
    const lock = await t.migrator.connect();
    try {
      await lock.query('begin');
      await lock.query('lock table app.audit_log in access exclusive mode');
      const response = await t.call(admin.browser, INVITE, { naam: 'Rollback', email, rol: 'user' });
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

describe('rij voor een account dat intussen actief of weg is (outbox/AC-24)', () => {
  test('outbox/AC-24: een rij voor een actief account: geen mail, failed_at met ALREADY_ACTIVE, geen nieuwe poging', async () => {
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

  test('outbox/AC-24: een account dat niet (meer) bestaat: sendCoreMail geeft AccountNotFoundError en verstuurt niets', async () => {
    const error = await rejection(sendCoreMail(t.auth, { kind: 'core.invitation', userId: 'bestaat-niet' }));

    expect(error).toBeInstanceOf(AccountNotFoundError);
  });

  test('outbox/AC-24: een account dat tijdens het verzenden verdwijnt: geen mail, de cascade neemt de rij mee en markeren doet niets (lease_lost)', async () => {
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

describe('geen persoonsgegevens in rij of log (outbox/AC-25, outbox/AC-38)', () => {
  test('outbox/AC-25: na uitnodigen, een SMTP-fout en een geslaagde verzending staan adres, link en token niet in de rij of de log', async () => {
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
    for (const secret of [email, token, '/uitnodiging', 'ECONNREFUSED', '127.0.0.1']) {
      expect(text).not.toContain(secret);
    }
  });

  test('outbox/AC-38: een SMTP-afwijzing met het adres in de tekst geeft SMTP_ERROR; geen log bevat adres, link, token of servertekst en Better Auth logt geen "Failed to run background task"', async () => {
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
      '/uitnodiging',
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

describe('verboden rollen (outbox/AC-26)', () => {
  test('outbox/AC-26: user op invite en reinvite: FORBIDDEN, geen rij', async () => {
    const user = await t.account('user');
    const admin = await mfaAdmin();
    const { id } = await invite(admin, uniqueEmail('outbox-forbidden'));
    const before = await outboxCount();

    const invited = await t.call(user.browser, INVITE, { naam: 'X', email: uniqueEmail('outbox-user'), rol: 'user' });
    const reinvited = await t.call(user.browser, reinviteOf(id), {});

    expect([invited.status, await json(invited)]).toMatchObject([403, { code: 'FORBIDDEN' }]);
    expect([reinvited.status, await json(reinvited)]).toMatchObject([403, { code: 'FORBIDDEN' }]);
    expect(await outboxCount()).toBe(before);
  });

  test('outbox/AC-26: admin zonder MFA op invite en reinvite: MFA_REQUIRED, geen rij', async () => {
    const withoutMfa = await t.account('admin');
    const admin = await mfaAdmin();
    const { id } = await invite(admin, uniqueEmail('outbox-no-mfa'));
    const before = await outboxCount();

    const invited = await t.call(withoutMfa.browser, INVITE, {
      naam: 'X',
      email: uniqueEmail('outbox-nomfa'),
      rol: 'user',
    });
    const reinvited = await t.call(withoutMfa.browser, reinviteOf(id), {});

    expect([invited.status, await json(invited)]).toMatchObject([403, { code: 'MFA_REQUIRED' }]);
    expect([reinvited.status, await json(reinvited)]).toMatchObject([403, { code: 'MFA_REQUIRED' }]);
    expect(await outboxCount()).toBe(before);
  });
});
