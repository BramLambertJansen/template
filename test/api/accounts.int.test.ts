import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, afterEach, beforeEach, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { buildApp } from '../../src/api/app.ts';
import { createServices } from '../../src/api/services.ts';
import { encodeCursor } from '../../src/core/shared/cursor.ts';
import { accountContracts } from '../../src/shared/account.ts';
import { RATE_LIMIT_MAX } from '../../src/core/shared/limits.ts';
import { beginTestDb, createPool, type TestDb, type TestUser } from '../../src/core/api/db/testing.ts';
import {
  APP_ORIGIN,
  Browser,
  createTestApp,
  deliverInvitation,
  inviteAndSend,
  latestMailTo,
  required,
  tokenFrom,
  uniqueEmail,
  invitationGreeting,
} from '../auth/harness.ts';
import { actorOf } from '../jobs/mail-harness.ts';
import { createAccountTestApp } from './account-harness.ts';

const { accountsListContract, inviteContract } = accountContracts;

// Account management (spec accountbeheer, AC-5/6/7): list, invite and reinvite against the real database and
// Better Auth. The admin exists only in the test transaction (test kit), so other tests see no extra admin.
// realApp: the app with real sessions, for the steps of the invitee themselves (set password).
const { auth, pool: apiPool, app: realApp } = createTestApp();
const services = createServices(auth);
const pool = createPool(required('MIGRATOR_DATABASE_URL'));
const migrator = new pg.Pool({ connectionString: required('MIGRATOR_DATABASE_URL'), max: 1 });
afterAll(async () => {
  await Promise.all([pool.end(), apiPool.end(), migrator.end()]);
});

let db: TestDb;
beforeEach(async () => {
  db = await beginTestDb(pool);
});
afterEach(async () => {
  await db.rollback();
});

function call(user: TestUser, path: string, body?: unknown): Promise<Response> {
  const app = buildApp({
    appOrigin: APP_ORIGIN,
    auth: user.auth,
    withUser: db.withUser,
    services,
    rateLimits: RATE_LIMIT_MAX,
  });
  const init: RequestInit =
    body === undefined
      ? {}
      : {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' },
          body: JSON.stringify(body),
        };
  return app.fetch(new Request(`${APP_ORIGIN}/api${path}`, init));
}

async function json(response: Response): Promise<unknown> {
  return response.json();
}

// Parse responses with the same contracts as the client: no casts.
const page = (value: unknown) => accountsListContract.output.parse(value);
const invited = (value: unknown) => inviteContract.output.parse(value);

describe('every account route: forbidden roles (spec accounts/AC-7) and admin without MFA', () => {
  const routes: [string, string, unknown][] = [
    ['GET /api/accounts', '/accounts', undefined],
    ['POST /api/accounts/invite', '/accounts/invite', { name: 'X', email: 'x@example.test', role: 'user' }],
    ['POST /api/accounts/:id/reinvite', '/accounts/unknown/reinvite', {}],
  ];

  test.each(routes)('%s: user → 403 FORBIDDEN, admin without MFA → 403 MFA_REQUIRED', async (_, path, body) => {
    const user = await db.asUser('user');
    const admin = await db.asUser('admin', { sessionStrength: 'password' });

    const forUser = await call(user, path, body);
    const forAdmin = await call(admin, path, body);
    expect([forUser.status, await json(forUser)]).toMatchObject([403, { code: 'FORBIDDEN' }]);
    expect([forAdmin.status, await json(forAdmin)]).toMatchObject([403, { code: 'MFA_REQUIRED' }]);
  });
});

describe('GET /api/accounts', () => {
  test('an admin with MFA sees all accounts, newest first, per page with a number', async () => {
    const admin = await db.asUser('admin', { name: 'Test Admin' });
    const mine = new Set([admin.actor.userId]);
    for (let i = 0; i < 30; i += 1) mine.add((await db.asUser('user', { name: `User ${String(i)}` })).actor.userId);

    const seen: { id: string; createdAt: string }[] = [];
    let pages = 0;
    let total: number;
    do {
      const response = await call(admin, `/accounts?page=${String(pages + 1)}`);
      expect(response.status).toBe(200);
      const body = await json(response);
      const result = page(body);
      expect(result.items.length).toBeLessThanOrEqual(25);
      seen.push(...result.items);
      total = z.object({ total: z.object({ count: z.number() }) }).parse(body).total.count;
      pages += 1;
    } while (pages * 25 < total);

    expect(seen).toHaveLength(total);
    expect(new Set(seen.map((item) => item.id)).size).toBe(seen.length);
    expect([...mine].filter((id) => !seen.some((item) => item.id === id))).toStrictEqual([]);
    const order = seen.map((item) => item.createdAt);
    expect(order).toStrictEqual([...order].sort((a, b) => Date.parse(b) - Date.parse(a)));
  });

  test('role and status: invited without a password, ISO time', async () => {
    const admin = await db.asUser('admin', { name: 'Test Admin' });
    const result = page(await json(await call(admin, '/accounts')));
    const own = result.items.find((item) => item.id === admin.actor.userId);

    expect(own).toMatchObject({ name: 'Test Admin', role: 'admin', status: 'invited' });
    expect(Number.isNaN(Date.parse(own?.createdAt ?? ''))).toBe(false);
  });

  test('any cursor, tampered or well-formed: 400 VALIDATION, no SQL error', async () => {
    const admin = await db.asUser('admin');
    const wellFormed = encodeCursor(['newest', '2026-01-01T12:00:00.000Z', admin.actor.userId]);

    for (const cursor of ['broken', 'WyJ4Il0', 'eyJhIjoxfQ', wellFormed]) {
      const response = await call(admin, `/accounts?cursor=${cursor}`);
      expect([response.status, await json(response)]).toMatchObject([400, { code: 'VALIDATION' }]);
    }
  });
});

describe('POST /api/accounts/invite (spec accounts/AC-5)', () => {
  test('an admin invites: account with role, status invited, mail with name and link', async () => {
    const admin = await db.asUser('admin');
    const email = uniqueEmail('invited');
    const response = await call(admin, '/accounts/invite', { name: 'Nieuwe Collega', email, role: 'admin' });

    expect(response.status).toBe(200);
    const { id } = invited(await json(response));
    const listed = page(await json(await call(admin, '/accounts'))).items.find((item) => item.id === id);
    expect(listed).toMatchObject({ name: 'Nieuwe Collega', role: 'admin', status: 'invited' });
    // The row is in the test transaction (not committed): the mail the worker would send goes via sendCoreMail.
    await deliverInvitation(auth, id);
    const mail = await latestMailTo(email);
    expect(mail.text).toContain(invitationGreeting('Nieuwe Collega'));
    expect(tokenFrom(mail.text)).not.toBe('');
  });

  test('an existing email address (also in different case): 409 ALREADY_EXISTS', async () => {
    const admin = await db.asUser('admin');
    const email = uniqueEmail('duplicate');
    expect((await call(admin, '/accounts/invite', { name: 'First', email, role: 'user' })).status).toBe(200);

    const again = await call(admin, '/accounts/invite', { name: 'Second', email: email.toUpperCase(), role: 'user' });
    expect([again.status, await json(again)]).toMatchObject([409, { code: 'ALREADY_EXISTS' }]);
  });

  test.each([
    ['invalid email address', { name: 'X', email: 'not-an-address', role: 'user' }],
    ['empty name', { name: '  ', email: 'empty@example.test', role: 'user' }],
    ['unknown role', { name: 'X', email: 'role@example.test', role: 'boss' }],
    ['extra field', { name: 'X', email: 'extra@example.test', role: 'user', wachtwoord: 'x' }],
  ])('%s: 400 VALIDATION', async (_, body) => {
    const admin = await db.asUser('admin');
    const response = await call(admin, '/accounts/invite', body);

    expect([response.status, await json(response)]).toMatchObject([400, { code: 'VALIDATION' }]);
  });
});

describe('POST /api/accounts/:id/reinvite (spec accounts/AC-6)', () => {
  test('an invited account gets a new mail; the old link no longer works', async () => {
    const admin = await db.asUser('admin');
    const email = uniqueEmail('again');
    const { id } = invited(await json(await call(admin, '/accounts/invite', { name: 'Again', email, role: 'user' })));
    await deliverInvitation(auth, id);
    const oldToken = tokenFrom((await latestMailTo(email)).text);

    const response = await call(admin, `/accounts/${id}/reinvite`, {});
    expect([response.status, await json(response)]).toStrictEqual([200, null]);
    await deliverInvitation(auth, id);
    await expect.poll(async () => tokenFrom((await latestMailTo(email)).text)).not.toBe(oldToken);

    const browser = new Browser(realApp);
    const reset = await browser.post('/api/auth/reset-password', { token: oldToken, newPassword: 'ab-'.repeat(6) });
    expect(reset.status).toBe(400);
  });

  test('unknown account: 404 NOT_FOUND; active account: 409 ALREADY_ACTIVE', async () => {
    const admin = await db.asUser('admin');
    const email = uniqueEmail('active');
    const { userId } = await inviteAndSend(auth, { name: 'Active', email });
    await new Browser(realApp).post('/api/auth/reset-password', {
      token: tokenFrom((await latestMailTo(email)).text),
      newPassword: 'ab-'.repeat(6),
    });

    const unknown = await call(admin, '/accounts/does-not-exist/reinvite', {});
    const active = await call(admin, `/accounts/${userId}/reinvite`, {});
    expect([unknown.status, await json(unknown)]).toMatchObject([404, { code: 'NOT_FOUND' }]);
    expect([active.status, await json(active)]).toMatchObject([409, { code: 'ALREADY_ACTIVE' }]);
  });
});

// Spec mail-outbox, part C (outbox/AC-29 and outbox/AC-32): the invitation status in the account list, against the
// real stack with real sessions and committed rows (the test transaction above cannot update the outbox). The route
// puts a row in the outbox (state "queued"); `sent` and `failed` the test sets the way the worker does
// (sent_at, failed_at with a code from the fixed list).
describe('account list: invitation (outbox/AC-29, outbox/AC-32)', () => {
  const t = createAccountTestApp();
  afterAll(async () => {
    await t.close();
  });

  const tag = randomUUID().slice(0, 8);
  const emailOf = (name: string) => `ac29-${tag}-${name}@example.test`;
  const search = `ac29-${tag}`;

  async function mfaAdmin() {
    const admin = await t.account('admin', 'Admin');
    await t.enableTotp(admin.browser);
    return admin;
  }
  type Admin = Awaited<ReturnType<typeof mfaAdmin>>;

  async function inviteAs(admin: Admin, name: string): Promise<string> {
    const response = await t.call(admin.browser, 'POST /api/accounts/invite', {
      name: `Ac29 ${name}`,
      email: emailOf(name),
      role: 'user',
    });
    expect(response.status).toBe(200);
    return invited(await json(response)).id;
  }

  async function listed(admin: Admin) {
    const response = await t.call(admin.browser, `GET /api/accounts?q=${encodeURIComponent(search)}`);
    expect(response.status).toBe(200);
    // Strict contract: one field too many or too few makes this parse fail.
    return page(await json(response)).items;
  }

  const markFailed = (userId: string) =>
    t.migrator.query(
      "update app.mail_outbox set failed_at = now(), last_error = 'SMTP_ERROR', recipient = null where user_id = $1",
      [userId],
    );

  test('invited: queued, sent or failed according to the outbox; active and blocked: null (without a row: db/tests/accounts.sql, outbox/AC-13)', async () => {
    const admin = await mfaAdmin();
    const queued = await inviteAs(admin, 'queued');
    const sent = await inviteAs(admin, 'sent');
    const failed = await inviteAs(admin, 'failed');
    await t.migrator.query('update app.mail_outbox set sent_at = now(), recipient = null where user_id = $1', [sent]);
    await markFailed(failed);
    const active = await t.account('user', 'Ac29 active');
    await t.migrator.query('update better_auth."user" set email = $2 where id = $1', [
      active.userId,
      emailOf('active'),
    ]);
    // Blocking works only on an active account (ACCOUNT_INVITED on an invited account).
    const blockedAccount = await t.account('user', 'Ac29 blocked');
    const blocked = blockedAccount.userId;
    await t.migrator.query('update better_auth."user" set email = $2 where id = $1', [blocked, emailOf('blocked')]);
    await t.withUser(actorOf(admin.userId, 'mfa'), (tx) =>
      tx.execute(sql`select app.set_account_blocked(${blocked}, true)`),
    );

    const items = await listed(admin);
    const byId = new Map(items.map((item) => [item.id, item]));
    expect(byId.get(queued)).toMatchObject({ status: 'invited', invitation: 'queued' });
    expect(byId.get(sent)).toMatchObject({ status: 'invited', invitation: 'sent' });
    expect(byId.get(failed)).toMatchObject({ status: 'invited', invitation: 'failed' });
    expect(byId.get(active.userId)).toMatchObject({ status: 'active', invitation: null });
    expect(byId.get(blocked)).toMatchObject({ status: 'blocked', invitation: null });
  });

  test('the newest row decides: after inviting again after a failed invitation the list shows queued again', async () => {
    const admin = await mfaAdmin();
    const id = await inviteAs(admin, 'again');
    await markFailed(id);
    expect((await listed(admin)).find((item) => item.id === id)?.invitation).toBe('failed');

    const response = await t.call(admin.browser, `POST /api/accounts/${id}/reinvite`, {});
    expect(response.status).toBe(200);
    expect((await listed(admin)).find((item) => item.id === id)?.invitation).toBe('queued');
  });

  test('outbox/AC-32: a user and an admin without MFA do not get the list, and the refusal does not name the invitation', async () => {
    const admin = await mfaAdmin();
    const id = await inviteAs(admin, 'leak');
    const user = await t.account('user', 'Ac29 user');
    const noMfa = await t.account('admin', 'Ac29 without MFA');
    const path = `GET /api/accounts?q=${encodeURIComponent(search)}`;

    const forUser = await t.call(user.browser, path);
    const forNoMfa = await t.call(noMfa.browser, path);
    const bodies = [await json(forUser), await json(forNoMfa)];
    expect([forUser.status, bodies[0]]).toMatchObject([403, { code: 'FORBIDDEN' }]);
    expect([forNoMfa.status, bodies[1]]).toMatchObject([403, { code: 'MFA_REQUIRED' }]);
    expect(JSON.stringify(bodies)).not.toContain('invitation');
    // The admin does see the status (so the refusal does not come from an empty list).
    expect((await listed(admin)).find((item) => item.id === id)?.invitation).toBe('queued');
  });
});
