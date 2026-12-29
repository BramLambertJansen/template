import { mailTexts } from '../../src/core/api/mail/texts.ts';
import pg from 'pg';
import { afterAll, describe, expect, test } from 'vitest';
import { Browser, required, uniqueEmail } from '../auth/harness.ts';
import { countMails, createAccountTestApp, NEW_PASSWORD, PASSWORD } from './account-harness.ts';
import { changePassword, openAccessSteps, outcome } from './end-open-access-harness.ts';

// Spec eigen-account, "Ending what was open" (AC-23 to AC-25 and AC-30): the transaction rolls back as a whole when it
// fails, keeps the lock order of accepting an invitation and does not bring an ended session back (`pnpm test:db`).
const t = createAccountTestApp();
// Its app connections give up on a held lock after 250 ms (55P03), so that ending what was open fails.
const impatient = createAccountTestApp({ lockTimeoutMs: 250 });
const holders = new pg.Pool({ connectionString: required('AUTH_DATABASE_URL'), max: 1 });
afterAll(async () => {
  await Promise.all([t.close(), impatient.close(), holders.end()]);
});

const s = openAccessSteps(t);
const slow = openAccessSteps(impatient);

const LINK_ROWS = `select 1 from verification where value = $1 and identifier like 'reset-password:%' for update`;
const USER_ROW = 'select 1 from "user" where id = $1 for no key update';

// Runs work while another transaction holds the lock; the lock is released afterwards, also on a failure.
async function holding<T>(lock: string, userId: string, work: (holderPid: number) => Promise<T>): Promise<T> {
  const holder = await holders.connect();
  try {
    await holder.query('begin');
    await holder.query(lock, [userId]);
    const { rows } = await holder.query<{ pid: number }>('select pg_backend_pid() as pid');
    return await work(rows[0]?.pid ?? 0);
  } finally {
    await holder.query('rollback').catch(() => undefined);
    holder.release();
  }
}

async function isBlocking(holderPid: number): Promise<boolean> {
  const { rows } = await t.migrator.query(
    'select 1 from pg_locks l where not l.granted and $1 = any(pg_blocking_pids(l.pid))',
    [holderPid],
  );
  return rows.length > 0;
}

describe('ending what was open fails on a lock', () => {
  test('eigen-account/AC-23: password change: 500 without Set-Cookie, new password set, version and link unchanged', async () => {
    const { browser, email, userId } = await impatient.account('user');
    const link = await slow.openLink(userId);
    const { session_version: version } = await slow.userRow(userId);

    // FOR NO KEY UPDATE lets the change itself through (the new session only needs a key share) and stops the raise of
    // session_version, after the links have been deleted: this proves the rollback.
    const response = await holding(USER_ROW, userId, () => changePassword(browser));

    expect(response.status).toBe(500);
    expect(response.headers.getSetCookie()).toStrictEqual([]);
    await expect(impatient.signIn(email, NEW_PASSWORD)).resolves.toBeInstanceOf(Browser);
    await expect(impatient.signIn(email, PASSWORD)).rejects.toThrow('sign-in failed: 401');
    expect((await slow.userRow(userId)).session_version).toBe(version);
    expect(await slow.linkExists(link)).toBe(true);
  });

  test('eigen-account/AC-30: email change: INTERNAL_ERROR, address changed, sessions and link stay, no notice', async () => {
    const { browser: a, email, userId } = await impatient.account('user');
    const b = await impatient.signIn(email);
    const link = await slow.openLink(userId);
    const newEmail = uniqueEmail('held');
    const token = await slow.startEmailChange(a, email, newEmail);
    const { session_version: version } = await slow.userRow(userId);

    // Not the user row: the email change itself updates that one.
    const response = await holding(LINK_ROWS, userId, () => slow.confirmEmail(a, token));

    expect(await outcome(response)).toStrictEqual([500, 'INTERNAL_ERROR']);
    const after = await slow.userRow(userId);
    expect([after.email, after.session_version]).toStrictEqual([newEmail, version]);
    expect((await a.get('/api/me')).status).toBe(200);
    expect((await b.get('/api/me')).status).toBe(200);
    expect(await slow.linkExists(link)).toBe(true);
    expect(await countMails(email, mailTexts.emailChanged.subject)).toBe(0);
  });
});

describe('lock order', () => {
  test('eigen-account/AC-24: a password change waiting on a reset-link row does not hold the user row yet', async () => {
    const { browser, userId } = await t.account('user');
    await s.openLink(userId);
    let pending: Promise<Response> | undefined;
    try {
      await holding(LINK_ROWS, userId, async (holderPid) => {
        pending = changePassword(browser);
        await expect.poll(() => isBlocking(holderPid), { timeout: 3000, interval: 50 }).toBe(true);

        // FOR NO KEY UPDATE, not FOR KEY SHARE: the latter goes together with a raised session_version.
        const probe = await t.migrator
          .query('select 1 from better_auth."user" where id = $1 for no key update nowait', [userId])
          .then(() => 'locked-ok')
          .catch((error: unknown) => (error instanceof Error && 'code' in error ? String(error.code) : 'error'));
        expect(probe).toBe('locked-ok');
      });

      expect((await pending)?.status).toBe(200);
    } finally {
      await pending?.catch(() => undefined);
    }
  });
});

describe('endOpenAccess and the session that stays', () => {
  async function sessionOf(userId: string): Promise<string> {
    const { rows } = await t.authDb.query<{ id: string }>('select id from session where "userId" = $1', [userId]);
    expect(rows).toHaveLength(1);
    return rows[0]?.id ?? '';
  }

  test('eigen-account/AC-25: a current session that stays survives with the new version', async () => {
    const { browser, userId } = await t.account('user');
    const { session_version: version } = await s.userRow(userId);

    await expect(t.auth.endOpenAccess(userId, await sessionOf(userId))).resolves.toBeUndefined();

    expect((await s.userRow(userId)).session_version).toBe(version + 1);
    expect((await browser.get('/api/me')).status).toBe(200);
  });

  test('eigen-account/AC-25: a session that is already behind the user does not come back as the one that stays', async () => {
    const { userId } = await t.account('user');
    const sessionId = await sessionOf(userId);
    await t.migrator.query('update better_auth."user" set session_version = session_version + 1 where id = $1', [
      userId,
    ]);

    await expect(t.auth.endOpenAccess(userId, sessionId)).resolves.toBeUndefined();

    expect(await t.sessionsOf(userId)).toStrictEqual([]);
  });
});
