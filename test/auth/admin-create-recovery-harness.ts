import { spawn, spawnSync } from 'node:child_process';
import pg from 'pg';
import { expect } from 'vitest';
import { z } from 'zod';
import { createInvitationMail } from '../../src/core/api/account/invitation-mail.ts';
import { passwordResetMail } from '../../src/core/api/mail/password-reset.ts';
import { mailTextSets } from '../../src/core/api/mail/texts.ts';
import { invitationMailTextSets } from '../../src/core/shared/account/mail-texts.ts';
import { UI_LOCALES } from '../../src/core/shared/language.ts';
import { accountMailTexts } from '../../src/shared/account.ts';
import { APP_LANGUAGE, APP_NAME } from '../../src/shared/app.ts';
import { createAccountTestApp, json, mailsTo, PASSWORD } from '../api/account-harness.ts';
import { openAccessSteps, outcome, SESSION_COOKIE } from '../api/end-open-access-harness.ts';
import { Browser, freshTotp, required } from './harness.ts';

// Setup for the integration tests of the emergency recovery with `admin:create` (spec accountbeheer, accounts/AC-29 to
// AC-43): the script runs as a real process against the database and Mailpit of the runner.

// The subjects as the script writes them.
const ANYONE = { name: 'x', url: 'http://localhost/x' };
const recoveryMailLanguage = {
  texts: mailTextSets[APP_LANGUAGE],
  invitationTexts: invitationMailTextSets[APP_LANGUAGE],
  locale: UI_LOCALES[APP_LANGUAGE],
};
export const RESET_SUBJECT = passwordResetMail(
  { ...ANYONE, appName: APP_NAME, to: 'x@template.test' },
  recoveryMailLanguage,
).subject;
const invitationMail = createInvitationMail({
  appName: APP_NAME,
  texts: accountMailTexts,
  language: recoveryMailLanguage,
});
const INVITATION_SUBJECT = invitationMail({ ...ANYONE, email: 'x@template.test' }).subject;
export const BOTH_FLAGS = ['--reset-mfa', '--reset-password'];
export const DEAD_SMTP = 'smtp://127.0.0.1:1';

// Output lines, verbatim from the spec.
export const STEP_2 = '✓ old password disabled; sessions, waiting logins and open password links ended.';
export const STEP_4 =
  '✓ 2FA cleared; sessions, waiting logins and open password links ended; at the next login the admin sets up TOTP again.';
export const halfway = (email: string) =>
  `✗ ${email}: stopped halfway; the steps with ✓ are done. Fix the cause and run the same command again.`;

// A test runs the script at most twice, each time with a possible lock_timeout of 5 s and the start-up.
export const TEST_TIMEOUT = 60_000;
const RUN_TIMEOUT = 25_000;

export interface Run {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

const scriptArgs = (email: string, flags: readonly string[], script = 'scripts/admin-create.mjs') => [
  script,
  '--email',
  email,
  ...flags,
];

function runScript(args: readonly string[], env: Record<string, string>): Run {
  return spawnSync(process.execPath, args, {
    env: { ...process.env, ...env },
    encoding: 'utf8',
    timeout: RUN_TIMEOUT,
  });
}

export function adminCreate(email: string, flags: readonly string[], env: Record<string, string> = {}): Run {
  return runScript(scriptArgs(email, flags), env);
}

// `account:recover` (accounts/AC-47 to AC-60) takes the address only.
export function accountRecover(email: string, env: Record<string, string> = {}): Run {
  return runScript(scriptArgs(email, [], 'scripts/account-recover.mjs'), env);
}

// The same without blocking the test, for a test that acts while the script waits.
export function startAdminCreate(email: string, flags: readonly string[]) {
  const child = spawn(process.execPath, scriptArgs(email, flags), { env: process.env, timeout: RUN_TIMEOUT });
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8').on('data', (chunk: string) => (stdout += chunk));
  child.stderr.setEncoding('utf8').on('data', (chunk: string) => (stderr += chunk));
  const done = new Promise<Run>((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (status) => {
      resolve({ status, stdout, stderr });
    });
  });
  return { done, hasExited: () => child.exitCode !== null || child.signalCode !== null, stop: () => child.kill() };
}

export function recoverySetup() {
  const t = createAccountTestApp();
  const s = openAccessSteps(t);
  // Own pools for the connections that hold a lock: the pools of the test app have one connection each.
  const migratorHolders = new pg.Pool({ connectionString: required('MIGRATOR_DATABASE_URL'), max: 1 });
  const authHolders = new pg.Pool({ connectionString: required('AUTH_DATABASE_URL'), max: 1 });

  // The account of AC-29: an admin with a password and TOTP, a session, a waiting login and an open reset link.
  // AC-47 takes the same for a `user`.
  async function openAccount(role: 'admin' | 'user' = 'admin') {
    const account = await t.account(role);
    const { uri } = await s.enrol(account.browser);
    const waiting = await s.waitingLogin(account.email);
    const link = await s.openLink(account.userId);
    expect((await account.browser.get('/api/me')).status).toBe(200);
    return { ...account, uri, waiting, link };
  }

  async function signIn(email: string, password: string) {
    const browser = new Browser(t.app);
    const response = await browser.post('/api/auth/sign-in/email', { email, password });
    return { browser, response };
  }

  // The password gives the same 401 as a password that was never set.
  async function expectRefusedPassword(email: string, password = PASSWORD): Promise<void> {
    const given = await outcome((await signIn(email, password)).response);
    const wrong = await outcome((await signIn(email, 'zz-'.repeat(6))).response);
    expect(given).toStrictEqual(wrong);
    expect(given[0]).toBe(401);
  }

  // Password correct, but only the second step follows: no session.
  async function expectSecondStep(email: string, password = PASSWORD): Promise<void> {
    const { browser, response } = await signIn(email, password);
    expect(response.status).toBe(200);
    expect(await json(response)).toMatchObject({ twoFactorRedirect: true });
    expect(browser.cookies.has(SESSION_COOKIE)).toBe(false);
  }

  // The waiting login gets no session with a correct code.
  async function expectDeadLogin(waiting: Browser, uri: string): Promise<void> {
    const response = await waiting.post('/api/auth/two-factor/verify-totp', { code: freshTotp(uri) });
    expect(response.ok).toBe(false);
    expect(waiting.cookies.has(SESSION_COOKIE)).toBe(false);
  }

  async function factorRows(userId: string) {
    const { rows } = await t.authDb.query<{ id: string; secret: string }>(
      'select id, secret from "twoFactor" where "userId" = $1',
      [userId],
    );
    return rows;
  }

  async function factorOf(userId: string) {
    return { enabled: (await s.userRow(userId)).twoFactorEnabled, rows: await factorRows(userId) };
  }

  async function expectTotpOff(userId: string): Promise<void> {
    expect(await factorOf(userId)).toStrictEqual({ enabled: false, rows: [] });
  }

  async function expectTotpOn(userId: string): Promise<void> {
    const factor = await factorOf(userId);
    expect(factor.enabled).toBe(true);
    expect(factor.rows).toHaveLength(1);
  }

  async function passwordHashes(userId: string): Promise<string[]> {
    const { rows } = await t.authDb.query<{ password: string }>(
      `select password from account where "userId" = $1 and "providerId" = 'credential'`,
      [userId],
    );
    return rows.map((row) => row.password);
  }

  async function mailCounts(email: string) {
    // The pause of countMails: a mail that should not be there gets the time to arrive.
    await new Promise((resolve) => setTimeout(resolve, 500));
    const mails = await mailsTo(email);
    const count = (subject: string) => mails.filter((mail) => mail.subject === subject).length;
    return { all: mails.length, reset: count(RESET_SUBJECT), invitation: count(INVITATION_SUBJECT) };
  }

  // The audit rows core.account.reset_mfa of this account, read as app_definer (policy audit_log_definer_select).
  async function auditRows(userId: string): Promise<unknown[]> {
    const client = await t.migrator.connect();
    try {
      await client.query('begin');
      await client.query('set local role app_definer');
      const { rows } = await client.query(
        `select actor_id, db_role, action, target_type, target_id, request_id, details
           from app.audit_log where action = 'core.account.reset_mfa' and target_id = $1`,
        [userId],
      );
      return z.array(z.record(z.string(), z.unknown())).parse(rows);
    } finally {
      await client.query('rollback').catch(() => undefined);
      client.release();
    }
  }

  const close = () => Promise.all([t.close(), migratorHolders.end(), authHolders.end()]);

  return {
    t,
    s,
    migratorHolders,
    authHolders,
    close,
    openAccount,
    signIn,
    expectRefusedPassword,
    expectSecondStep,
    expectDeadLogin,
    factorOf,
    expectTotpOff,
    expectTotpOn,
    passwordHashes,
    mailCounts,
    auditRows,
  };
}

export interface Lock {
  readonly sql: string;
  readonly params?: readonly string[];
}

// Runs work while another transaction holds the lock; the lock is released afterwards, also on a failure.
export async function holding<T>(pool: pg.Pool, lock: Lock, work: (holderPid: number) => Promise<T> | T): Promise<T> {
  const holder = await pool.connect();
  try {
    await holder.query('begin');
    // auth_service would otherwise lose the lock after 10 s idle, while the script is still starting.
    await holder.query('set local idle_in_transaction_session_timeout = 0');
    const locked = await holder.query(lock.sql, [...(lock.params ?? [])]);
    // A row lock on nothing would make the test pass or fail for the wrong reason.
    if (locked.command === 'SELECT') expect(locked.rowCount).toBe(1);
    const { rows } = await holder.query<{ pid: number }>('select pg_backend_pid() as pid');
    return await work(rows[0]?.pid ?? 0);
  } finally {
    await holder.query('rollback').catch(() => undefined);
    holder.release();
  }
}

export const linkLock = (token: string): Lock => ({
  sql: 'select 1 from verification where identifier = $1 for update',
  params: [`reset-password:${token}`],
});
