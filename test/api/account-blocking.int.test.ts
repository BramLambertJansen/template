import { createHmac } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, describe, expect, test } from 'vitest';
import { inviteUser } from '../../src/core/api/auth/index.ts';
import { UserId } from '../../src/core/shared/ids.ts';
import { accountContracts } from '../../src/shared/account.ts';
import { Browser, required } from '../auth/harness.ts';
import { createAccountTestApp, json, PASSWORD } from './account-harness.ts';

const { accountsListContract } = accountContracts;

// Blocking and unblocking an account (spec accountbeheer-uitbreiding, ADR 0043): accounts/AC-11, accounts/AC-12,
// accounts/AC-14, accounts/AC-22, accounts/AC-23, the permissions per role and the race of two admins, against the real
// database and Better Auth (`pnpm test:db`).
// The rest (AC-13 and AC-24 at database level) is in db/tests/account_blocking.sql.
const t = createAccountTestApp();
afterAll(async () => {
  await t.close();
});

const BLOCK = (id: string) => `POST /api/accounts/${id}/block`;
const UNBLOCK = (id: string) => `POST /api/accounts/${id}/unblock`;

// An admin with an MFA session (the TOTP confirmation makes the session mfa).
async function mfaAdmin(name = 'Admin') {
  const admin = await t.account('admin', name);
  await t.enableTotp(admin.browser);
  return admin;
}

async function statusOf(admin: Browser, email: string): Promise<string | undefined> {
  const response = await t.call(admin, `GET /api/accounts?q=${encodeURIComponent(email)}`);
  expect(response.status).toBe(200);
  return accountsListContract.output.parse(await json(response)).items.find((item) => item.email === email)?.status;
}

// A session that comes into being during the blocking (AC-22): directly via internalAdapter, with the signed cookie
// as Better Auth sets it (value = token.signature, HMAC-SHA256 base64, URL-encoded).
async function ghostBrowser(userId: string, cookieName: string): Promise<Browser> {
  const { internalAdapter } = await t.auth.$context;
  const session = await internalAdapter.createSession(userId);
  // Outside a request the session gets version 0, while the account already went up at its first password
  // (eigen-account/AC-29). With the current version only the block can refuse this session.
  await t.authDb.query(
    'update session set session_version = u.session_version from "user" u where session.id = $1 and u.id = $2',
    [session.id, userId],
  );
  const signature = createHmac('sha256', required('AUTH_SECRET')).update(session.token).digest('base64');
  const browser = new Browser(t.app);
  browser.cookies.set(cookieName, encodeURIComponent(`${session.token}.${signature}`));
  return browser;
}

function sessionCookieName(browser: Browser): string {
  const name = [...browser.cookies.keys()].find((key) => key.endsWith('session_token'));
  if (name === undefined) throw new Error('no session cookie after signing in');
  return name;
}

describe.each([
  ['block', BLOCK],
  ['unblock', UNBLOCK],
])('POST /api/accounts/:id/%s: permissions and input (spec accounts/AC-19, ADR 0043)', (_, route) => {
  test('not signed in: 401 UNAUTHENTICATED', async () => {
    const response = await t.call(new Browser(t.app), route('x'), {});

    expect([response.status, await json(response)]).toMatchObject([401, { code: 'UNAUTHENTICATED' }]);
  });

  test('user: 403 FORBIDDEN, also with TOTP; the target account stays untouched', async () => {
    const victim = await t.account('user', 'Victim');
    const user = await t.account('user', 'Ordinary User');
    await t.enableTotp(user.browser);
    const response = await t.call(user.browser, route(victim.userId), {});

    expect([response.status, await json(response)]).toMatchObject([403, { code: 'FORBIDDEN' }]);
    expect((await victim.browser.get('/api/me')).status).toBe(200);
  });

  test('admin without MFA: 403 MFA_REQUIRED; the target account stays untouched', async () => {
    const victim = await t.account('user', 'Victim');
    const admin = await t.account('admin', 'Without MFA');
    const response = await t.call(admin.browser, route(victim.userId), {});

    expect([response.status, await json(response)]).toMatchObject([403, { code: 'MFA_REQUIRED' }]);
    expect((await victim.browser.get('/api/me')).status).toBe(200);
  });

  test('unknown account: 404 NOT_FOUND', async () => {
    const admin = await mfaAdmin();
    const response = await t.call(admin.browser, route('does-not-exist'), {});

    expect([response.status, await json(response)]).toMatchObject([404, { code: 'NOT_FOUND' }]);
  });

  test.each([
    ['extra field in the body', 'something', { rol: 'admin' }],
    ['an id of more than 200 characters', 'x'.repeat(201), {}],
  ])('%s: 400 VALIDATION', async (_case, id, body) => {
    const admin = await mfaAdmin();
    const response = await t.call(admin.browser, route(id), body);

    expect([response.status, await json(response)]).toMatchObject([400, { code: 'VALIDATION' }]);
  });
});

describe('blocking (AC-11)', () => {
  test('both sessions then give 401, the session rows are gone, the status is Blocked', async () => {
    const admin = await mfaAdmin();
    const user = await t.account('user', 'To Be Blocked');
    const second = await t.signIn(user.email);
    expect(await t.sessionsOf(user.userId)).toHaveLength(2);

    const response = await t.call(admin.browser, BLOCK(user.userId), {});

    expect([response.status, await json(response)]).toStrictEqual([200, null]);
    // Right after blocking, before any request from the user: only services.sessions.revokeAll can have done this.
    expect(await t.sessionsOf(user.userId)).toHaveLength(0);
    expect((await user.browser.get('/api/me')).status).toBe(401);
    expect((await second.get('/api/me')).status).toBe(401);
    expect(await statusOf(admin.browser, user.email)).toBe('geblokkeerd');
  });

  test('the list filters on the blocked status', async () => {
    const admin = await mfaAdmin();
    const user = await t.account('user', 'Filtered');
    await t.call(admin.browser, BLOCK(user.userId), {});

    const response = await t.call(
      admin.browser,
      `GET /api/accounts?status=geblokkeerd&q=${encodeURIComponent(user.email)}`,
    );
    const items = accountsListContract.output.parse(await json(response)).items;
    expect(items.map((item) => item.id)).toStrictEqual([user.userId]);
  });

  test('blocking is idempotent: 200 twice, still blocked and without sessions', async () => {
    const admin = await mfaAdmin();
    const user = await t.account('user', 'Twice');

    const first = await t.call(admin.browser, BLOCK(user.userId), {});
    const second = await t.call(admin.browser, BLOCK(user.userId), {});

    expect([first.status, second.status]).toStrictEqual([200, 200]);
    expect(await statusOf(admin.browser, user.email)).toBe('geblokkeerd');
  });

  test('blocking an invited account: 409 ACCOUNT_INVITED, the status stays Invited', async () => {
    const admin = await mfaAdmin();
    const email = `invited-${String(Date.now())}@template.test`;
    const { userId } = await inviteUser(t.auth, { name: 'Not Yet Active', email });
    await t.migrator.query('select app.assign_role($1, $2)', [userId, 'user']);

    const response = await t.call(admin.browser, BLOCK(userId), {});

    expect([response.status, await json(response)]).toMatchObject([409, { code: 'ACCOUNT_INVITED' }]);
    expect(await statusOf(admin.browser, email)).toBe('uitgenodigd');
  });
});

describe('own account (AC-14)', () => {
  test('an admin blocks themselves: 409 OWN_ACCOUNT; session and status stay', async () => {
    const admin = await mfaAdmin();
    const response = await t.call(admin.browser, BLOCK(admin.userId), {});

    expect([response.status, await json(response)]).toMatchObject([409, { code: 'OWN_ACCOUNT' }]);
    expect((await admin.browser.get('/api/me')).status).toBe(200);
    expect(await statusOf(admin.browser, admin.email)).toBe('actief');
  });
});

describe('unblocking (AC-12)', () => {
  test('the user can sign in again and the status is Active', async () => {
    const admin = await mfaAdmin();
    const user = await t.account('user', 'Back');
    await t.call(admin.browser, BLOCK(user.userId), {});
    await expect(t.signIn(user.email)).rejects.toThrow();

    const response = await t.call(admin.browser, UNBLOCK(user.userId), {});

    expect([response.status, await json(response)]).toStrictEqual([200, null]);
    const back = await t.signIn(user.email);
    expect((await back.get('/api/me')).status).toBe(200);
    expect(await statusOf(admin.browser, user.email)).toBe('actief');
  });

  test('unblocking an active account is no error (idempotent) and changes nothing', async () => {
    const admin = await mfaAdmin();
    const user = await t.account('user', 'Never Blocked');
    const response = await t.call(admin.browser, UNBLOCK(user.userId), {});

    expect([response.status, await json(response)]).toStrictEqual([200, null]);
    expect((await user.browser.get('/api/me')).status).toBe(200);
    expect(await statusOf(admin.browser, user.email)).toBe('actief');
  });
});

describe('signing in with a blocked account (AC-23)', () => {
  test('with the correct password: 4xx with code ACCOUNT_BLOCKED (not 500), no session, no cookie', async () => {
    const admin = await mfaAdmin();
    const user = await t.account('user', 'Blocked');
    await t.call(admin.browser, BLOCK(user.userId), {});

    const browser = new Browser(t.app);
    const response = await browser.post('/api/auth/sign-in/email', { email: user.email, password: PASSWORD });

    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(response.status).toBeLessThan(500);
    expect(await json(response)).toMatchObject({ code: 'ACCOUNT_BLOCKED' });
    expect(browser.cookies.size).toBe(0);
    expect(await t.sessionsOf(user.userId)).toHaveLength(0);
  });

  test('a user with TOTP also gets no session after the password (sign-in creates a session first)', async () => {
    const admin = await mfaAdmin();
    const user = await t.account('user', 'With TOTP');
    await t.enableTotp(user.browser);
    await t.call(admin.browser, BLOCK(user.userId), {});

    const response = await new Browser(t.app).post('/api/auth/sign-in/email', {
      email: user.email,
      password: PASSWORD,
    });

    expect(await json(response)).toMatchObject({ code: 'ACCOUNT_BLOCKED' });
    expect(await t.sessionsOf(user.userId)).toHaveLength(0);
  });

  test('with a wrong password: the ordinary sign-in error, no ACCOUNT_BLOCKED (no oracle for the password)', async () => {
    const admin = await mfaAdmin();
    const user = await t.account('user', 'No Oracle');
    await t.call(admin.browser, BLOCK(user.userId), {});

    const response = await new Browser(t.app).post('/api/auth/sign-in/email', {
      email: user.email,
      password: 'wrong-'.repeat(3),
    });

    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(await json(response)).not.toMatchObject({ code: 'ACCOUNT_BLOCKED' });
  });
});

describe('a session that comes into being after the blocking (AC-22)', () => {
  test('the next request gives 401 and the session row is gone', async () => {
    const admin = await mfaAdmin();
    const user = await t.account('user', 'Ghost Session');
    const cookieName = sessionCookieName(user.browser);
    await t.call(admin.browser, BLOCK(user.userId), {});
    const ghost = await ghostBrowser(user.userId, cookieName);
    expect(await t.sessionsOf(user.userId)).toHaveLength(1);

    const response = await ghost.get('/api/me');

    expect([response.status, await json(response)]).toMatchObject([401, { code: 'UNAUTHENTICATED' }]);
    expect(await t.sessionsOf(user.userId)).toHaveLength(0);
  });

  test('check of the setup: the same route for a non-blocked user gives 200', async () => {
    const user = await t.account('user', 'No Block');
    const ghost = await ghostBrowser(user.userId, sessionCookieName(user.browser));

    expect((await ghost.get('/api/me')).status).toBe(200);
  });
});

describe('two admins block each other at the same time (edge case of the last-admin rule)', () => {
  // Like test/auth/roles.int.test.ts: other int tests commit admins too, so first reset to only a and b.
  async function onlyAdmins(a: string, b: string): Promise<void> {
    const { rows } = await t.migrator.query<{ user_id: string }>(
      "select user_id from public.user_roles where role = 'admin' and user_id not in ($1, $2)",
      [a, b],
    );
    for (const row of rows) await t.migrator.query("select app.assign_role($1, 'user')", [row.user_id]);
  }

  async function blockedOf(ids: string[]): Promise<string[]> {
    const { rows } = await t.migrator.query<{ id: string }>(
      'select id from better_auth."user" where id = any($1) and blocked_at is not null',
      [ids],
    );
    return rows.map((row) => row.id);
  }

  test('in the database: exactly one succeeds, the other gets FORBIDDEN and one non-blocked admin remains', async () => {
    const [a, b] = [await mfaAdmin('Race A'), await mfaAdmin('Race B')];
    await onlyAdmins(a.userId, b.userId);
    const block = (actor: string, target: string) =>
      t.withUser({ userId: UserId.parse(actor), sessionStrength: 'mfa' }, async (tx) => {
        await tx.execute(sql`select pg_sleep(0.05)`);
        await tx.execute(sql`select app.set_account_blocked(${target}, true)`);
      });

    const results = await Promise.allSettled([block(a.userId, b.userId), block(b.userId, a.userId)]);

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.find((result): result is PromiseRejectedResult => result.status === 'rejected');
    expect(rejected?.reason).toMatchObject({ code: 'FORBIDDEN' });
    expect(await blockedOf([a.userId, b.userId])).toHaveLength(1);
  });

  test('via the API: exactly one 200; the other fails with 403 FORBIDDEN (or 401 if its session was already gone)', async () => {
    const [a, b] = [await mfaAdmin('Race C'), await mfaAdmin('Race D')];
    await onlyAdmins(a.userId, b.userId);

    const responses = await Promise.all([
      t.call(a.browser, BLOCK(b.userId), {}),
      t.call(b.browser, BLOCK(a.userId), {}),
    ]);

    const statuses = responses.map((response) => response.status).sort();
    expect(statuses.filter((status) => status === 200)).toHaveLength(1);
    const loser = responses.find((response) => response.status !== 200);
    expect([403, 401]).toContain(loser?.status);
    if (loser?.status === 403) expect(await json(loser)).toMatchObject({ code: 'FORBIDDEN' });
    expect(await blockedOf([a.userId, b.userId])).toHaveLength(1);
  });
});
