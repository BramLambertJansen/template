import { afterAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { accountPaths } from '../../src/shared/account.ts';
import { NEW_PASSWORD } from '../api/account-harness.ts';
import { outcome, strengthOf } from '../api/end-open-access-harness.ts';
import { inviteAndSend, latestMailTo, tokenFrom, uniqueEmail } from './harness.ts';
import {
  accountRecover,
  DEAD_SMTP,
  halfway,
  holding,
  recoverySetup,
  RESET_SUBJECT,
  type Run,
  STEP_2,
  TEST_TIMEOUT,
} from './admin-create-recovery-harness.ts';

// Recovery of any account with `account:recover` (spec accountbeheer, accounts/AC-47 to AC-55 and AC-60): real database,
// real script, Better Auth and Mailpit (`pnpm test:db`). AC-56 to AC-59 are test/scripts/account-recover.test.ts.
const h = recoverySetup();
const { t, s } = h;
afterAll(async () => {
  await h.close();
});

// Output lines, verbatim from the spec.
const STEP_4 =
  '✓ 2FA cleared; sessions, waiting logins and open password links ended; after signing in the person can set up TOTP again.';
const STEP_5 = '✓ link to set a new password sent; once it is set, all sessions expire.';
const noAccount = (email: string) => `✗ ${email}: no account with this address; nothing was changed.`;
const stays = (email: string, state: 'blocked' | 'deactivated') =>
  `! ${email}: this account is ${state} and stays ${state}; signing in works only after an administrator lifts that.`;

const firstLine = (run: Run) => run.stdout.split('\n')[0];

// The app database as app_definer, which may read the audit log and every role.
async function asDefiner(sql: string, userId: string): Promise<Record<string, unknown>[]> {
  const client = await t.migrator.connect();
  try {
    await client.query('begin');
    await client.query('set local role app_definer');
    const { rows } = await client.query(sql, [userId]);
    return z.array(z.record(z.string(), z.unknown())).parse(rows);
  } finally {
    await client.query('rollback').catch(() => undefined);
    client.release();
  }
}

const allAuditRows = (userId: string) =>
  asDefiner(
    `select id::text, actor_id, db_role, action, target_type, target_id, request_id, details
       from app.audit_log where target_id = $1 order by id`,
    userId,
  );

const roleOf = async (userId: string) =>
  (await asDefiner('select role from public.user_roles where user_id = $1', userId)).map((row) => row['role']);

const resetAuditRow = (userId: string) => ({
  actor_id: null,
  db_role: 'app_migrator',
  action: 'core.account.reset_mfa',
  target_type: 'account',
  target_id: userId,
  request_id: null,
  details: {},
});

// The audit rows that were not there before, without their ids.
async function newAuditRows(userId: string, before: readonly Record<string, unknown>[]) {
  const known = new Set(before.map((row) => row['id']));
  const rows = (await allAuditRows(userId)).filter((row) => !known.has(row['id']));
  return rows.map((row) => Object.fromEntries(Object.entries(row).filter(([name]) => name !== 'id')));
}

async function totpAccount(role: 'admin' | 'user' = 'user') {
  const account = await t.account(role);
  const { uri } = await s.enrol(account.browser);
  return { ...account, uri };
}

// Token of the newest reset mail (the harness's tokenFrom would include `&soort=reset`).
async function resetToken(email: string): Promise<string> {
  const mail = await latestMailTo(email);
  expect(mail.subject).toBe(RESET_SUBJECT);
  const match = new RegExp(`${accountPaths.invitation}\\?token=([^&\\s]+)&soort=reset`).exec(mail.text);
  return decodeURIComponent(match?.[1] ?? '');
}

async function setPasswordFromMail(email: string): Promise<void> {
  expect((await s.useLink(await resetToken(email), NEW_PASSWORD)).status).toBe(200);
}

async function expectPasswordSession(email: string) {
  const { browser, response } = await h.signIn(email, NEW_PASSWORD);
  expect(response.status).toBe(200);
  expect(await strengthOf(browser)).toBe('password');
  return browser;
}

describe('a user with a password and TOTP', { timeout: TEST_TIMEOUT }, () => {
  test('accounts/AC-47: old password, session, waiting login and link are gone, TOTP is off and one reset mail lets in', async () => {
    const account = await h.openAccount('user');
    const before = await h.mailCounts(account.email);

    const run = accountRecover(account.email);

    expect(run.status, run.stderr).toBe(0);
    await h.expectRefusedPassword(account.email);
    expect(await outcome(await account.browser.get('/api/me'))).toStrictEqual([401, 'UNAUTHENTICATED']);
    await h.expectDeadLogin(account.waiting, account.uri);
    expect(await t.sessionsOf(account.userId)).toStrictEqual([]);
    expect(await outcome(await s.useLink(account.link, NEW_PASSWORD))).toStrictEqual([400, 'INVALID_TOKEN']);
    await h.expectTotpOff(account.userId);
    const after = await h.mailCounts(account.email);
    expect([after.all - before.all, after.reset - before.reset]).toStrictEqual([1, 1]);
    await setPasswordFromMail(account.email);
    await expectPasswordSession(account.email);
    await h.expectRefusedPassword(account.email);
    const lines = run.stdout.split('\n').filter((line) => [STEP_2, STEP_4, STEP_5].includes(line));
    expect(lines).toStrictEqual([STEP_2, STEP_4, STEP_5]);
  });

  test('accounts/AC-48: the role stays user, one reset_mfa audit row is added and /api/accounts is forbidden', async () => {
    const account = await h.openAccount('user');
    const before = await allAuditRows(account.userId);

    const run = accountRecover(account.email);

    expect(run.status, run.stderr).toBe(0);
    expect(await roleOf(account.userId)).toStrictEqual(['user']);
    expect(await newAuditRows(account.userId, before)).toStrictEqual([resetAuditRow(account.userId)]);
    await setPasswordFromMail(account.email);
    const browser = await expectPasswordSession(account.email);
    expect(await outcome(await browser.get('/api/accounts'))).toStrictEqual([403, 'FORBIDDEN']);
  });

  test('accounts/AC-50: a held twoFactor row stops halfway with TOTP on and no mail; the next run finishes', async () => {
    const account = await h.openAccount('user');
    const before = await h.mailCounts(account.email);
    const lock = {
      sql: 'select 1 from better_auth."twoFactor" where "userId" = $1 for update',
      params: [account.userId],
    };

    const run = await holding(h.migratorHolders, lock, () => accountRecover(account.email));

    expect(run.status, run.stdout).toBe(1);
    expect(run.stderr).toContain(halfway(account.email));
    // The held row is the cause: lock_timeout.
    expect(run.stderr).toContain('55P03');
    await h.expectRefusedPassword(account.email);
    expect(await t.sessionsOf(account.userId)).toStrictEqual([]);
    expect(await s.linkExists(account.link)).toBe(false);
    await h.expectTotpOn(account.userId);
    expect(await h.mailCounts(account.email)).toStrictEqual(before);
    expect(await h.auditRows(account.userId)).toStrictEqual([]);
    expect(run.stdout).toContain(STEP_2);
    expect(run.stdout).not.toContain(STEP_4);
    // TOTP is still on here, so only the ending can stop this login.
    await h.expectDeadLogin(account.waiting, account.uri);

    const again = accountRecover(account.email);

    expect(again.status, again.stderr).toBe(0);
    expect(await h.auditRows(account.userId)).toHaveLength(1);
    expect((await h.mailCounts(account.email)).reset).toBe(before.reset + 1);
  });

  test('accounts/AC-51: with a dead mail server password and TOTP are gone; the same command then sends the reset mail', async () => {
    const account = await totpAccount();
    const before = await h.mailCounts(account.email);

    const run = accountRecover(account.email, { SMTP_URL: DEAD_SMTP });

    expect(run.status, run.stderr).toBe(1);
    expect(run.stderr).toContain(
      `✗ ${account.email}: the link could not be sent (SMTP). Check SMTP_URL and then run again: pnpm account:recover --email ${account.email}`,
    );
    await h.expectRefusedPassword(account.email);
    await h.expectTotpOff(account.userId);

    const again = accountRecover(account.email);

    expect(again.status, again.stderr).toBe(0);
    const after = await h.mailCounts(account.email);
    expect(after).toStrictEqual({ all: before.all + 1, reset: before.reset + 1, invitation: before.invitation });
    expect(await h.auditRows(account.userId)).toHaveLength(1);
  });

  test('accounts/AC-60: a TOTP secret that the command cannot decrypt does not stop it', async () => {
    const account = await totpAccount();
    const before = await h.mailCounts(account.email);

    // The account was enrolled under the AUTH_SECRET of the test app; the command gets another one.
    const run = accountRecover(account.email, { AUTH_SECRET: 'rotated-'.repeat(5) });

    expect(run.status, run.stderr).toBe(0);
    await h.expectTotpOff(account.userId);
    expect((await h.mailCounts(account.email)).reset).toBe(before.reset + 1);
  });
});

describe('other accounts and addresses', { timeout: TEST_TIMEOUT }, () => {
  test('accounts/AC-49: an unknown address changes nothing: no account and no mail', async () => {
    const email = uniqueEmail('recover-unknown');

    const run = accountRecover(email);

    expect(run.stderr).toBe(`${noAccount(email)}\n`);
    expect(run.status).toBe(1);
    const { rowCount } = await t.authDb.query('select 1 from "user" where email = $1', [email]);
    expect(rowCount).toBe(0);
    expect((await h.mailCounts(email)).all).toBe(0);
  });

  test('accounts/AC-52: an admin keeps the role, loses TOTP and gets no audit row about the role', async () => {
    const account = await totpAccount('admin');
    const before = await allAuditRows(account.userId);

    // Typed with spaces and capitals: the command trims and lowers the address.
    const run = accountRecover(` ${account.email.toUpperCase()} `);

    expect(run.status, run.stderr).toBe(0);
    await h.expectTotpOff(account.userId);
    expect(await roleOf(account.userId)).toStrictEqual(['admin']);
    expect(await newAuditRows(account.userId, before)).toStrictEqual([resetAuditRow(account.userId)]);
  });

  test('accounts/AC-55: an invited account gets one new invitation, the old link ends and no password is set', async () => {
    const email = uniqueEmail('recover-invited-user');
    const { userId } = await inviteAndSend(t.auth, { name: 'Invited User', email });
    await t.migrator.query("select app.assign_role($1, 'user')", [userId]);
    const oldToken = tokenFrom((await latestMailTo(email)).text);
    const before = await h.mailCounts(email);

    const run = accountRecover(email);

    expect(run.status, run.stderr).toBe(0);
    expect(await outcome(await s.useLink(oldToken, NEW_PASSWORD))).toStrictEqual([400, 'INVALID_TOKEN']);
    const after = await h.mailCounts(email);
    expect(after).toStrictEqual({ all: before.all + 1, reset: before.reset, invitation: before.invitation + 1 });
    expect(await roleOf(userId)).toStrictEqual(['user']);
    expect(await h.passwordHashes(userId)).toStrictEqual([]);
  });
});

type Column = 'blocked_at' | 'deactivated_at';

async function setNow(userId: string, column: Column): Promise<void> {
  await t.migrator.query(`update better_auth."user" set ${column} = now() where id = $1`, [userId]);
}

async function valueOf(userId: string, column: Column): Promise<unknown> {
  const { rows } = await t.migrator.query<{ value: unknown }>(
    `select ${column} as value from better_auth."user" where id = $1`,
    [userId],
  );
  return rows[0]?.value;
}

// The run says that the state stays, does not lift it, and the new password is refused with `code`.
async function expectStillShut(column: Column, state: 'blocked' | 'deactivated', code: string) {
  const account = await totpAccount();
  await setNow(account.userId, column);
  const set = await valueOf(account.userId, column);
  expect(set).toBeInstanceOf(Date);

  const run = accountRecover(account.email);

  expect(run.status, run.stderr).toBe(0);
  expect(firstLine(run)).toBe(stays(account.email, state));
  await h.expectRefusedPassword(account.email);
  await h.expectTotpOff(account.userId);
  expect(await valueOf(account.userId, column)).toStrictEqual(set);
  await setPasswordFromMail(account.email);
  const { response } = await h.signIn(account.email, NEW_PASSWORD);
  expect(await outcome(response)).toStrictEqual([403, code]);
  return account;
}

describe('a blocked or deactivated account', { timeout: TEST_TIMEOUT }, () => {
  test('accounts/AC-53: a blocked account stays blocked and says so first, also when it is deactivated too', async () => {
    const account = await expectStillShut('blocked_at', 'blocked', 'ACCOUNT_BLOCKED');
    await setNow(account.userId, 'deactivated_at');

    const run = accountRecover(account.email);

    expect(run.status, run.stderr).toBe(0);
    expect(firstLine(run)).toBe(stays(account.email, 'blocked'));
  });

  test('accounts/AC-54: a deactivated account stays deactivated and says so first', async () => {
    await expectStillShut('deactivated_at', 'deactivated', 'ACCOUNT_DEACTIVATED');
  });
});
