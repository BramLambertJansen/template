import { afterAll, describe, expect, test } from 'vitest';
import { testPasswordHashing } from '../../src/core/api/auth/testing.ts';
import { NEW_PASSWORD, PASSWORD } from '../api/account-harness.ts';
import { outcome, strengthOf } from '../api/end-open-access-harness.ts';
import { Browser, inviteAndSend, latestMailTo, tokenFrom, uniqueEmail } from './harness.ts';
import {
  adminCreate,
  BOTH_FLAGS,
  DEAD_SMTP,
  halfway,
  holding,
  linkLock,
  recoverySetup,
  RESET_SUBJECT,
  startAdminCreate,
  STEP_2,
  STEP_4,
  TEST_TIMEOUT,
} from './admin-create-recovery-harness.ts';
import { accountPaths } from '../../src/shared/account.ts';

// Emergency recovery with `admin:create` (spec accountbeheer, accounts/AC-29 to AC-36, AC-41 and AC-43): real database,
// real script, Better Auth and Mailpit (`pnpm test:db`). AC-37 is db/tests/second_factor_reset.sql.
const h = recoverySetup();
const { t, s } = h;
afterAll(async () => {
  await h.close();
});

// Token of the newest reset mail (the harness's tokenFrom would include `&soort=reset`).
async function resetToken(email: string): Promise<string> {
  const mail = await latestMailTo(email);
  expect(mail.subject).toBe(RESET_SUBJECT);
  const match = new RegExp(`${accountPaths.invitation}\\?token=([^&\\s]+)&soort=reset`).exec(mail.text);
  return decodeURIComponent(match?.[1] ?? '');
}

const useLink = (token: string) => s.useLink(token, NEW_PASSWORD);

async function linkExpiresWithinAnHour(token: string): Promise<boolean | undefined> {
  const { rows } = await t.authDb.query<{ ok: boolean }>(
    `select "expiresAt" <= now() + interval '1 hour' as ok from verification where identifier = $1`,
    [`reset-password:${token}`],
  );
  return rows[0]?.ok;
}

async function expectPasswordSession(email: string, password: string): Promise<Browser> {
  const { browser, response } = await h.signIn(email, password);
  expect(response.status).toBe(200);
  expect(await strengthOf(browser)).toBe('password');
  return browser;
}

async function expectEnded(account: Awaited<ReturnType<typeof h.openAccount>>): Promise<void> {
  expect(await outcome(await account.browser.get('/api/me'))).toStrictEqual([401, 'UNAUTHENTICATED']);
  expect(await t.sessionsOf(account.userId)).toStrictEqual([]);
  await h.expectDeadLogin(account.waiting, account.uri);
  expect(await t.sessionsOf(account.userId)).toStrictEqual([]);
}

describe('both flags on an admin with a password and TOTP', { timeout: TEST_TIMEOUT }, () => {
  test('accounts/AC-29: old password, session, waiting login and link are gone, TOTP is off and one reset mail lets in', async () => {
    const account = await h.openAccount();
    const before = await h.mailCounts(account.email);

    const run = adminCreate(account.email, BOTH_FLAGS);

    expect(run.status, run.stderr).toBe(0);
    await h.expectRefusedPassword(account.email);
    await expectEnded(account);
    expect(await outcome(await useLink(account.link))).toStrictEqual([400, 'INVALID_TOKEN']);
    await h.expectTotpOff(account.userId);
    const after = await h.mailCounts(account.email);
    expect([after.all - before.all, after.reset - before.reset]).toStrictEqual([1, 1]);
    const token = await resetToken(account.email);
    expect(await linkExpiresWithinAnHour(token)).toBe(true);
    expect((await useLink(token)).status).toBe(200);
    await expectPasswordSession(account.email, NEW_PASSWORD);
    await h.expectRefusedPassword(account.email);
    expect(run.stdout).toContain(STEP_2);
    expect(run.stdout).toContain(STEP_4);
    expect(run.stdout.indexOf(STEP_2)).toBeLessThan(run.stdout.indexOf(STEP_4));
  });

  test('accounts/AC-30: a held twoFactor row stops halfway with TOTP on and no mail; the next run finishes', async () => {
    const account = await h.openAccount();
    const before = await h.mailCounts(account.email);
    const lock = {
      sql: 'select 1 from better_auth."twoFactor" where "userId" = $1 for update',
      params: [account.userId],
    };

    const run = await holding(h.migratorHolders, lock, () => adminCreate(account.email, BOTH_FLAGS));

    expect(run.status, run.stdout).toBe(1);
    expect(run.stderr).toContain(halfway(account.email));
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

    const again = adminCreate(account.email, BOTH_FLAGS);

    expect(again.status, again.stderr).toBe(0);
    expect(await h.auditRows(account.userId)).toHaveLength(1);
    expect((await h.mailCounts(account.email)).reset).toBe(before.reset + 1);
  });

  test('accounts/AC-31: with a dead mail server password and TOTP are gone; --reset-password then sends the reset mail', async () => {
    const account = await h.openAccount();
    const before = await h.mailCounts(account.email);

    const run = adminCreate(account.email, BOTH_FLAGS, { SMTP_URL: DEAD_SMTP });

    expect(run.status, run.stdout).toBe(1);
    expect(run.stderr).toContain(
      `✗ ${account.email}: the link could not be sent (SMTP). Check SMTP_URL and then run again: pnpm admin:create --email ${account.email} --reset-password`,
    );
    await h.expectRefusedPassword(account.email);
    await h.expectTotpOff(account.userId);

    const again = adminCreate(account.email, ['--reset-password']);

    expect(again.status, again.stderr).toBe(0);
    const after = await h.mailCounts(account.email);
    expect(after).toStrictEqual({ all: before.all + 1, reset: before.reset + 1, invitation: before.invitation });
  });
});

describe('an invited account', { timeout: TEST_TIMEOUT }, () => {
  test('accounts/AC-32: both flags end the old invitation link, send one new invitation and set no password', async () => {
    const email = uniqueEmail('recover-invited');
    const { userId } = await inviteAndSend(t.auth, { name: 'Invited Admin', email });
    await t.migrator.query("select app.assign_role($1, 'admin')", [userId]);
    const oldToken = tokenFrom((await latestMailTo(email)).text);
    const before = await h.mailCounts(email);

    const run = adminCreate(email, BOTH_FLAGS);

    expect(run.status, run.stderr).toBe(0);
    const after = await h.mailCounts(email);
    expect(after).toStrictEqual({ all: before.all + 1, reset: before.reset, invitation: before.invitation + 1 });
    expect(await h.passwordHashes(userId)).toStrictEqual([]);
    expect(await outcome(await useLink(oldToken))).toStrictEqual([400, 'INVALID_TOKEN']);
    expect(await h.passwordHashes(userId)).toStrictEqual([]);
  });
});

describe('one flag', { timeout: TEST_TIMEOUT }, () => {
  test('accounts/AC-33: --reset-mfa alone ends session, waiting login and link, sends nothing and keeps the password', async () => {
    const account = await h.openAccount();
    const before = await h.mailCounts(account.email);

    const run = adminCreate(account.email, ['--reset-mfa']);

    expect(run.status, run.stderr).toBe(0);
    await expectEnded(account);
    expect(await outcome(await useLink(account.link))).toStrictEqual([400, 'INVALID_TOKEN']);
    expect(await h.mailCounts(account.email)).toStrictEqual(before);
    await expectPasswordSession(account.email, PASSWORD);
  });

  test('accounts/AC-34: --reset-mfa writes one audit row; a second run adds none and still ends a new session', async () => {
    const account = await t.account('admin');
    await s.enrol(account.browser);
    const row = {
      actor_id: null,
      db_role: 'app_migrator',
      action: 'core.account.reset_mfa',
      target_type: 'account',
      target_id: account.userId,
      request_id: null,
      details: {},
    };

    const run = adminCreate(account.email, ['--reset-mfa']);

    expect(run.status, run.stderr).toBe(0);
    expect(await h.auditRows(account.userId)).toStrictEqual([row]);
    const between = await expectPasswordSession(account.email, PASSWORD);

    const again = adminCreate(account.email, ['--reset-mfa']);

    expect(again.status, again.stderr).toBe(0);
    expect(await h.auditRows(account.userId)).toStrictEqual([row]);
    expect(await strengthOf(between)).toBeNull();
  });

  test('accounts/AC-35: when the audit row cannot be written, TOTP stays as it was', async () => {
    const account = await t.account('admin');
    await s.enrol(account.browser);
    const before = await h.factorOf(account.userId);
    expect(before.rows).toHaveLength(1);

    const run = await holding(h.migratorHolders, { sql: 'lock table app.audit_log in share mode' }, () =>
      adminCreate(account.email, ['--reset-mfa']),
    );

    expect(run.status, run.stdout).toBe(1);
    expect(run.stderr).toContain(halfway(account.email));
    // lock_not_available: the lock stopped it, not something else.
    expect(run.stderr).toContain('55P03');
    expect(await h.factorOf(account.userId)).toStrictEqual(before);
    expect(await h.auditRows(account.userId)).toStrictEqual([]);
  });

  // Guard: holds before the build too.
  test('accounts/AC-36: --reset-password alone changes nothing until the link is used', async () => {
    const account = await t.account('admin');
    await s.enrol(account.browser);
    const before = await h.mailCounts(account.email);

    const run = adminCreate(account.email, ['--reset-password']);

    expect(run.status, run.stderr).toBe(0);
    expect((await h.mailCounts(account.email)).reset).toBe(before.reset + 1);
    expect((await account.browser.get('/api/me')).status).toBe(200);
    await h.expectTotpOn(account.userId);
    await h.expectSecondStep(account.email);

    expect((await useLink(await resetToken(account.email))).status).toBe(200);
    await h.expectRefusedPassword(account.email);
  });
});

// Waits until some backend waits for a lock of the holder; false when the script ends without ever doing so.
async function blocksOn(holderPid: number, hasExited: () => boolean): Promise<boolean> {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const { rows } = await t.migrator.query(
      'select 1 from pg_locks l where not l.granted and $1 = any(pg_blocking_pids(l.pid))',
      [holderPid],
    );
    if (rows.length > 0) return true;
    if (hasExited()) return false;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return false;
}

// Another password lands in the credential row while the script waits in step 2 for the link row.
async function writeDuringStep2(account: Awaited<ReturnType<typeof h.openAccount>>, password: string) {
  const [before] = await h.passwordHashes(account.userId);
  const hash = await testPasswordHashing.hash(password);
  let script: ReturnType<typeof startAdminCreate> | undefined;
  try {
    await holding(h.authHolders, linkLock(account.link), async (holderPid) => {
      script = startAdminCreate(account.email, BOTH_FLAGS);
      expect(await blocksOn(holderPid, script.hasExited), 'the script waits for the link row').toBe(true);
      // Step 2 has committed its own hash by now.
      expect((await h.passwordHashes(account.userId))[0]).not.toBe(before);
      await t.authDb.query(`update account set password = $2 where "userId" = $1 and "providerId" = 'credential'`, [
        account.userId,
        hash,
      ]);
    });
    return await script?.done;
  } finally {
    script?.stop();
  }
}

describe('a held link row', { timeout: TEST_TIMEOUT }, () => {
  test('accounts/AC-41: ending fails after clearing TOTP; the next run ends the link without a second audit row', async () => {
    const account = await t.account('admin');
    await s.enrol(account.browser);
    const link = await s.openLink(account.userId);

    const run = await holding(h.authHolders, linkLock(link), () => adminCreate(account.email, ['--reset-mfa']));

    expect(run.status, run.stdout).toBe(1);
    expect(run.stderr).toContain(halfway(account.email));
    expect(run.stdout).not.toContain(STEP_4);
    await h.expectTotpOff(account.userId);
    expect(await h.auditRows(account.userId)).toHaveLength(1);
    expect(await s.linkExists(link)).toBe(true);

    const again = adminCreate(account.email, ['--reset-mfa']);

    expect(again.status, again.stderr).toBe(0);
    expect(again.stdout).toContain(STEP_4);
    expect(await s.linkExists(link)).toBe(false);
    expect(await h.auditRows(account.userId)).toHaveLength(1);
  });

  test('accounts/AC-43: a password set during step 2 stops the run with TOTP on; the next run disables it', async () => {
    const account = await h.openAccount();
    const before = await h.mailCounts(account.email);
    const other = 'ef-'.repeat(6);

    const run = await writeDuringStep2(account, other);

    expect(run?.status, run?.stdout).toBe(1);
    expect(run?.stdout).toContain(STEP_2);
    expect(run?.stderr).toContain(halfway(account.email));
    expect(run?.stderr).toContain('another password was set while this command ran');
    await h.expectTotpOn(account.userId);
    expect(await h.auditRows(account.userId)).toStrictEqual([]);
    expect(await h.mailCounts(account.email)).toStrictEqual(before);
    await h.expectSecondStep(account.email, other);

    const again = adminCreate(account.email, BOTH_FLAGS);

    expect(again.status, again.stderr).toBe(0);
    await h.expectRefusedPassword(account.email, other);
  });
});
