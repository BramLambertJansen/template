import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { createAuth, sendCoreMail, AccountNotFoundError, type Auth } from '../../src/core/api/auth/index.ts';
import { testPasswordHashing } from '../../src/core/api/auth/testing.ts';
import { createPool, createWithJob } from '../../src/core/api/db/testing.ts';
import type { JobLog } from '../../src/core/api/jobs/index.ts';
import { createSmtpMailer } from '../../src/core/api/mail/smtp.ts';
import * as limits from '../../src/core/shared/limits.ts';
import { MAIL_BACKOFF_SECONDS } from '../../src/core/shared/limits.ts';
import { inviteContract } from '../../src/shared/contracts/accounts.ts';
import { APP_ORIGIN, Browser, required, uniqueEmail } from '../auth/harness.ts';
import { outboxRows, rejection, seedAccount, seedRow, setSendAfter } from '../jobs/mail-harness.ts';
import { closeMailWorkerHarness, deliverQueued, quiesceOutbox, runMailRound } from '../jobs/mail-worker-harness.ts';
import { createAccountTestApp, json, mailCountNow, mailsTo, NEW_PASSWORD } from './account-harness.ts';

// De resetlink via de outbox (spec mail-outbox, deel D: outbox/AC-39 t/m AC-43), tegen de echte stack: route, Better Auth,
// `core.mail` uit coreJobs als app_jobs, Mailpit en de database (`pnpm test:db`, R-TEST-01). De route zet alleen een
// `core.password_reset`-rij in de outbox; de worker (één ronde, zie test/jobs/mail-worker-harness.ts) maakt de link en verstuurt
// de mail. SMTP-uitval is een echte onbereikbare SMTP-URL. OV-15 (aanbeveling): een account dat niet actief is, geeft last_error
// NOT_FOUND. De meldingstekst (outbox/AC-44) staat in src/web/features/accounts/account-reset-link.test.tsx en e2e/.
const t = createAccountTestApp();
const jobsPool = createPool(required('JOBS_DATABASE_URL'), { applicationName: 'mail-outbox-reset-test', max: 4 });
const withJob = createWithJob(jobsPool);
const extraAuths: Auth[] = [];

// Better Auth met een eigen `sendMail` (de resetmail gaat via Mailing, niet via sendInvitation): SMTP onbereikbaar, poort 1
// weigert de verbinding.
function smtpDown(): Auth {
  const unreachable = createSmtpMailer('smtp://127.0.0.1:1', 'no-reply@template.test');
  const auth = createAuth({
    origin: APP_ORIGIN,
    secret: required('AUTH_SECRET'),
    databaseUrl: required('AUTH_DATABASE_URL'),
    clientIpHeader: required('CLIENT_IP_HEADER'),
    sendInvitation: () => Promise.resolve(),
    sendMail: unreachable,
    passwordHashing: testPasswordHashing,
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
// Elke test begint met een lege wachtrij: rijen van eerdere tests kunnen voorgaan in de claim.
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
const RESET_SUBJECT = `Nieuw wachtwoord instellen voor ${new URL(APP_ORIGIN).hostname}`;
const RESET_KIND = 'core.password_reset';

async function mfaAdmin() {
  const admin = await t.account('admin', 'Beheerder');
  await t.enableTotp(admin.browser);
  return admin;
}
type Admin = Awaited<ReturnType<typeof mfaAdmin>>;

const requestReset = (admin: Admin | { browser: Browser }, id: string) => t.call(admin.browser, RESET(id), {});
const round = (auth: Auth) => runMailRound(auth, { withJob, log });
const deliver = (auth: Auth, userId: string) => deliverQueued(auth, userId, { withJob, log });
const applyReset = (token: string) =>
  new Browser(t.app).post('/api/auth/reset-password', { token, newPassword: NEW_PASSWORD });

// De resetmails aan een adres (nieuwste eerst).
async function resetMails(email: string) {
  return (await mailsTo(email)).filter((mail) => mail.subject === RESET_SUBJECT);
}

// De resetlink heeft `&soort=reset`; tokenFrom uit de harness zou dat meenemen.
function resetTokenFrom(text: string): string {
  const match = /\/uitnodiging\?token=([^&\s]+)&soort=reset/.exec(text);
  if (match?.[1] === undefined) throw new Error('geen resetlink (soort=reset) in de mail');
  return decodeURIComponent(match[1]);
}

async function singleRow(userId: string) {
  const rows = await outboxRows(t.migrator, userId);
  expect(rows).toHaveLength(1);
  const [row] = rows;
  if (row === undefined) throw new Error('geen rij');
  return row;
}

// De reset-tokenrijen van een gebruiker (value = user id).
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

// De auditregels van een verzoek voor een doel (alleen app_definer mag ze lezen, zoals in mail-outbox.int.test.ts).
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
  if (email === undefined) throw new Error('geen account');
  return email;
}

describe('resetlink via de outbox (outbox/AC-39)', () => {
  test('outbox/AC-39: de route geeft 200 zonder mail; er staat één core.password_reset-rij, de auditregel uit dezelfde commit en er is nog geen token', async () => {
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

  test('outbox/AC-39: na één ronde van core.mail staat de resetmail (soort reset) in Mailpit en de link werkt', async () => {
    const admin = await mfaAdmin();
    const user = await t.account('user', 'Rita Reset');
    expect((await requestReset(admin, user.userId)).status).toBe(200);

    await deliver(t.auth, user.userId);

    const mails = await resetMails(user.email);
    expect(mails).toHaveLength(1);
    expect(mails[0]?.text).toContain(`${APP_ORIGIN}/uitnodiging?token=`);
    expect(mails[0]?.text).toContain('&soort=reset');
    expect((await singleRow(user.userId)).sent_at).not.toBeNull();
    expect((await applyReset(resetTokenFrom(mails[0]?.text ?? ''))).status).toBe(200);
  });

  test('outbox/AC-39: een eerdere resetlink is direct ongeldig (vóór elke worker-ronde) en alleen de nieuwe werkt', async () => {
    const admin = await mfaAdmin();
    const user = await t.account('user', 'Rita Reset');
    expect((await requestReset(admin, user.userId)).status).toBe(200);
    await deliver(t.auth, user.userId);
    const first = resetTokenFrom((await resetMails(user.email))[0]?.text ?? '');
    expect(await tokenCount(user.userId)).toBe(1);

    expect((await requestReset(admin, user.userId)).status).toBe(200);

    // De tokens gaan vóór de commit van de route weg, niet pas bij de volgende mail.
    expect(await tokenCount(user.userId)).toBe(0);
    expect((await applyReset(first)).status).toBe(400);
    await deliver(t.auth, user.userId);
    const mails = await resetMails(user.email);
    expect(mails).toHaveLength(2);
    expect((await applyReset(resetTokenFrom(mails[0]?.text ?? ''))).status).toBe(200);
  });
});

describe('weigeringen laten niets achter (outbox/AC-40)', () => {
  // Elke weigering: geen outbox-rij, geen auditregel en een geplant reset-token blijft staan.
  async function expectUntouched(response: Response, targetId: string, planted: boolean): Promise<void> {
    expect(await outboxRows(t.migrator, targetId)).toHaveLength(0);
    expect(await auditActions(response.headers.get('x-request-id'), targetId)).toStrictEqual([]);
    if (planted) expect(await tokenCount(targetId)).toBe(1);
  }

  test('outbox/AC-40: NOT_FOUND voor een onbekend id', async () => {
    const admin = await mfaAdmin();

    const response = await requestReset(admin, 'bestaat-niet');

    expect([response.status, await json(response)]).toMatchObject([404, { code: 'NOT_FOUND' }]);
    await expectUntouched(response, 'bestaat-niet', false);
  });

  test('outbox/AC-40: ACCOUNT_INVITED voor een uitgenodigd account', async () => {
    const admin = await mfaAdmin();
    const invited = await t.call(admin.browser, INVITE, {
      naam: 'Nog Niet Actief',
      email: uniqueEmail('reset-outbox-invited'),
      rol: 'user',
    });
    const { id } = inviteContract.output.parse(await json(invited));
    const inviteRows = await outboxRows(t.migrator, id);
    await plantToken(id);

    const response = await requestReset(admin, id);

    expect([response.status, await json(response)]).toMatchObject([409, { code: 'ACCOUNT_INVITED' }]);
    // Alleen de uitnodigingsrij van het uitnodigen zelf staat er; geen resetrij en geen auditregel van deze aanvraag.
    expect(await outboxRows(t.migrator, id)).toHaveLength(inviteRows.length);
    expect((await outboxRows(t.migrator, id)).map((row) => row.kind)).not.toContain(RESET_KIND);
    expect(await auditActions(response.headers.get('x-request-id'), id)).toStrictEqual([]);
    expect(await tokenCount(id)).toBe(1);
  });

  test('outbox/AC-40: ACCOUNT_BLOCKED voor een geblokkeerd account', async () => {
    const admin = await mfaAdmin();
    const user = await t.account('user', 'Geblokkeerd');
    expect((await t.call(admin.browser, BLOCK(user.userId), {})).status).toBe(200);
    await plantToken(user.userId);

    const response = await requestReset(admin, user.userId);

    expect([response.status, await json(response)]).toMatchObject([409, { code: 'ACCOUNT_BLOCKED' }]);
    await expectUntouched(response, user.userId, true);
  });

  test('outbox/AC-40: ACCOUNT_DEACTIVATED voor een gedeactiveerd account', async () => {
    const admin = await mfaAdmin();
    const user = await t.account('user', 'Gedeactiveerd');
    expect((await t.call(admin.browser, DEACTIVATE(user.userId), {})).status).toBe(200);
    await plantToken(user.userId);

    const response = await requestReset(admin, user.userId);

    expect([response.status, await json(response)]).toMatchObject([409, { code: 'ACCOUNT_DEACTIVATED' }]);
    await expectUntouched(response, user.userId, true);
  });

  test('outbox/AC-40: FORBIDDEN voor een user (ook met TOTP)', async () => {
    const target = await t.account('user', 'Doelwit');
    const user = await t.account('user', 'Gewone Gebruiker');
    await t.enableTotp(user.browser);
    await plantToken(target.userId);

    const response = await requestReset(user, target.userId);

    expect([response.status, await json(response)]).toMatchObject([403, { code: 'FORBIDDEN' }]);
    await expectUntouched(response, target.userId, true);
  });

  test('outbox/AC-40: MFA_REQUIRED voor een admin zonder MFA', async () => {
    const target = await t.account('user', 'Doelwit');
    const withoutMfa = await t.account('admin', 'Zonder MFA');
    await plantToken(target.userId);

    const response = await requestReset(withoutMfa, target.userId);

    expect([response.status, await json(response)]).toMatchObject([403, { code: 'MFA_REQUIRED' }]);
    await expectUntouched(response, target.userId, true);
  });

  test.each([
    ['een extra veld in de body', (id: string) => ({ route: RESET(id), body: { rol: 'admin' } })],
    ['een id van meer dan 200 tekens', () => ({ route: RESET('x'.repeat(201)), body: {} })],
  ])('outbox/AC-40: VALIDATION bij %s', async (_case, build) => {
    const admin = await mfaAdmin();
    const target = await t.account('user', 'Doelwit');
    await plantToken(target.userId);
    const { route, body } = build(target.userId);

    const response = await t.call(admin.browser, route, body);

    expect([response.status, await json(response)]).toMatchObject([400, { code: 'VALIDATION' }]);
    await expectUntouched(response, target.userId, true);
  });
});

describe('account niet meer actief bij het verzenden (outbox/AC-41)', () => {
  async function expectDefinitiveFailure(userId: string, email: string, mailsBefore: number): Promise<void> {
    const row = await singleRow(userId);
    // OV-15 (aanbeveling): NOT_FOUND ook voor een bestaand maar niet actief account.
    expect(row).toMatchObject({ last_error: 'NOT_FOUND', sent_at: null, recipient: null, attempts: 1 });
    expect(row.failed_at).not.toBeNull();
    expect(await mailCountNow(email)).toBe(mailsBefore);
    expect(await tokenCount(userId)).toBe(0);
    // Geen nieuwe poging.
    await round(t.auth);
    expect((await singleRow(userId)).attempts).toBe(1);
  }

  test.each([
    ['geblokkeerd', BLOCK],
    ['gedeactiveerd', DEACTIVATE],
  ])(
    'outbox/AC-41: een account dat tussen aanvraag en verzending %s wordt: geen mail, geen token, failed_at met NOT_FOUND',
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

  test('outbox/AC-41: een account dat niet (meer) bestaat: sendCoreMail geeft AccountNotFoundError en verstuurt niets', async () => {
    const error = await rejection(sendCoreMail(t.auth, { kind: RESET_KIND, userId: 'bestaat-niet' }));

    expect(error).toBeInstanceOf(AccountNotFoundError);
  });

  test('outbox/AC-41: een account dat tijdens het verzenden verdwijnt: geen mail en geen tokenrij', async () => {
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

  test('outbox/AC-41: een core.password_reset-rij voor een uitgenodigd account verstuurt nooit een uitnodiging', async () => {
    const userId = await seedAccount(t.migrator, 'reset-outbox-invited'); // zonder credential
    const email = await emailOf(userId);
    await seedRow(t.migrator, userId, { kind: RESET_KIND });

    await deliver(t.auth, userId);

    await expectDefinitiveFailure(userId, email, 0);
    expect(await mailsTo(email)).toStrictEqual([]);
  });
});

describe('TTL en dubbele aanvraag (outbox/AC-42)', () => {
  test('outbox/AC-42: de tokenrij verloopt uiterlijk RESET_LINK_TTL_SECONDS na het verzenden', async () => {
    // De TTL staat in limits.ts; de waarde zelf is 1 uur (accounts/AC-16).
    const ttl: unknown = Reflect.get(limits, 'RESET_LINK_TTL_SECONDS');
    expect(ttl).toBe(3600);
    const admin = await mfaAdmin();
    const user = await t.account('user', 'Rita Reset');
    expect((await requestReset(admin, user.userId)).status).toBe(200);

    await deliver(t.auth, user.userId);

    const token = resetTokenFrom((await resetMails(user.email))[0]?.text ?? '');
    expect(await expiresWithin(token, Number(ttl))).toBe(true);
  });

  test('outbox/AC-42: twee resetlinks terwijl de eerste rij wacht geven één rij en één mail', async () => {
    const admin = await mfaAdmin();
    const user = await t.account('user', 'Rita Reset');

    expect((await requestReset(admin, user.userId)).status).toBe(200);
    expect((await requestReset(admin, user.userId)).status).toBe(200);

    expect(await outboxRows(t.migrator, user.userId)).toHaveLength(1);
    await deliver(t.auth, user.userId);
    expect(await resetMails(user.email)).toHaveLength(1);
  });
});

describe('SMTP-uitval en herstel (outbox/AC-43)', () => {
  test('outbox/AC-43: met SMTP onbereikbaar slaagt de route; SMTP_ERROR met backoff, zonder adres, link of servertekst in rij of log; na herstel wordt de mail verstuurd', async () => {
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
    for (const secret of [user.email, '/uitnodiging', 'soort=reset', 'ECONNREFUSED', '127.0.0.1']) {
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
