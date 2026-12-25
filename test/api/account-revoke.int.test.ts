import { afterAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { accountContracts } from '../../src/shared/account.ts';
import { Browser, latestMailTo, tokenFrom, uniqueEmail } from '../auth/harness.ts';
import { deliverQueued } from '../jobs/mail-worker-harness.ts';
import { createAccountTestApp, json, mailCountNow, NEW_PASSWORD } from './account-harness.ts';

const { accountsListContract, inviteContract } = accountContracts;

// Revoking an invitation (spec accountbeheer-uitbreiding, namespace accounts): accounts/AC-15 and the revoke part of
// accounts/AC-19, the RLS safety nets, the audit row core.account.revoke and the races (a) to (d) from the Test plan,
// against the real database, Better Auth and Mailpit (`pnpm test:db`). Reset link (AC-16) is outside it.
const t = createAccountTestApp();
afterAll(async () => {
  await t.close();
});

const INVITE = 'POST /api/accounts/invite';
const REVOKE = (id: string) => `DELETE /api/accounts/${id}/invitation`;
const BLOCK = (id: string) => `POST /api/accounts/${id}/block`;
const DEACTIVATE = (id: string) => `POST /api/accounts/${id}/deactivate`;

async function mfaAdmin(name = 'Admin') {
  const admin = await t.account('admin', name);
  await t.enableTotp(admin.browser);
  return admin;
}

// An invitation via the route (role and outbox row as in production); the mail goes after a round of the worker (spec
// mail-outbox, part B), with the token from the mail.
async function invited(admin: Browser, email = uniqueEmail('revoke')) {
  const response = await t.call(admin, INVITE, { naam: 'Not Yet Active', email, rol: 'user' });
  expect(response.status).toBe(200);
  const { id } = inviteContract.output.parse(await json(response));
  await deliverQueued(t.auth, id);
  const token = tokenFrom((await latestMailTo(email)).text);
  return { id, email, token };
}

async function listed(admin: Browser, email: string) {
  const response = await t.call(admin, `GET /api/accounts?q=${encodeURIComponent(email)}`);
  expect(response.status).toBe(200);
  return accountsListContract.output.parse(await json(response)).items.find((item) => item.email === email);
}

const accept = (token: string) =>
  new Browser(t.app).post('/api/auth/reset-password', { token, newPassword: NEW_PASSWORD });

async function userExists(id: string): Promise<boolean> {
  const { rows } = await t.authDb.query('select 1 from "user" where id = $1', [id]);
  return rows.length === 1;
}

async function accountRows(userId: string): Promise<number> {
  const { rows } = await t.authDb.query('select 1 from account where "userId" = $1', [userId]);
  return rows.length;
}

async function tokenRows(token: string): Promise<number> {
  const { rows } = await t.authDb.query('select 1 from verification where identifier = $1', [
    `reset-password:${token}`,
  ]);
  return rows.length;
}

const auditRow = z.object({
  action: z.string(),
  actor_id: z.string().nullable(),
  target_type: z.string().nullable(),
  target_id: z.string().nullable(),
  details: z.record(z.string(), z.unknown()),
});

// Like test/api/accounts-audit.int.test.ts: read as app_definer (policy audit_log_definer_select).
async function auditRowsFor(requestId: string) {
  const client = await t.migrator.connect();
  try {
    await client.query('begin');
    await client.query('set local role app_definer');
    const { rows } = await client.query(
      'select action, actor_id, target_type, target_id, details from app.audit_log where request_id = $1 order by action',
      [requestId],
    );
    return rows.map((row) => auditRow.parse(row));
  } finally {
    await client.query('rollback').catch(() => undefined);
    client.release();
  }
}

function requestIdOf(response: Response): string {
  const id = response.headers.get('x-request-id');
  if (id === null) throw new Error('no X-Request-Id in the response');
  return id;
}

describe('DELETE /api/accounts/:id/invitation: permissions and input (spec accounts/AC-19)', () => {
  test('not signed in: 401 UNAUTHENTICATED', async () => {
    const response = await t.call(new Browser(t.app), REVOKE('x'), {});

    expect([response.status, await json(response)]).toMatchObject([401, { code: 'UNAUTHENTICATED' }]);
  });

  test('accounts/AC-19: user: 403 FORBIDDEN, also with TOTP; the invitation stays', async () => {
    const admin = await mfaAdmin();
    const target = await invited(admin.browser);
    const user = await t.account('user', 'Ordinary User');
    await t.enableTotp(user.browser);

    const response = await t.call(user.browser, REVOKE(target.id), {});

    expect([response.status, await json(response)]).toMatchObject([403, { code: 'FORBIDDEN' }]);
    expect((await listed(admin.browser, target.email))?.status).toBe('uitgenodigd');
    expect(await tokenRows(target.token)).toBe(1);
  });

  test('accounts/AC-19: admin without MFA: 403 MFA_REQUIRED; the invitation stays', async () => {
    const admin = await mfaAdmin();
    const target = await invited(admin.browser);
    const zonderMfa = await t.account('admin', 'Without MFA');

    const response = await t.call(zonderMfa.browser, REVOKE(target.id), {});

    expect([response.status, await json(response)]).toMatchObject([403, { code: 'MFA_REQUIRED' }]);
    expect((await listed(admin.browser, target.email))?.status).toBe('uitgenodigd');
    expect(await tokenRows(target.token)).toBe(1);
  });

  test.each([
    // DELETE ignores the body (create-app.ts), so the extra field goes along as a query; .strict() refuses it.
    ['extra field in the query', `${REVOKE('something')}?rol=admin`],
    ['an id of more than 200 characters', REVOKE('x'.repeat(201))],
  ])('accounts/AC-15: %s: 400 VALIDATION, before the handler', async (_case, request) => {
    const admin = await mfaAdmin();
    const response = await t.call(admin.browser, request);

    expect([response.status, await json(response)]).toMatchObject([400, { code: 'VALIDATION' }]);
  });
});

describe('revoking (accounts/AC-15)', () => {
  test('the account disappears from the list, the link gives a 400 (INVITATION_INVALID in the web), the same address can be invited again', async () => {
    const admin = await mfaAdmin();
    const target = await invited(admin.browser);
    expect((await listed(admin.browser, target.email))?.status).toBe('uitgenodigd');

    const response = await t.call(admin.browser, REVOKE(target.id), {});

    expect([response.status, await json(response)]).toStrictEqual([200, null]);
    expect(await listed(admin.browser, target.email)).toBeUndefined();
    expect(await userExists(target.id)).toBe(false);
    expect(await tokenRows(target.token)).toBe(0);
    expect((await accept(target.token)).status).toBe(400);

    const mailsBefore = await mailCountNow(target.email);
    const again = await t.call(admin.browser, INVITE, { naam: 'Again', email: target.email, rol: 'user' });
    expect(again.status).toBe(200);
    const againId = inviteContract.output.parse(await json(again)).id;
    expect(againId).not.toBe(target.id);
    await deliverQueued(t.auth, againId);
    await expect.poll(() => mailCountNow(target.email)).toBe(mailsBefore + 1);
    expect((await listed(admin.browser, target.email))?.status).toBe('uitgenodigd');
  });

  test('the role assignment of the account is deleted along with it (cascade on user_roles)', async () => {
    const admin = await mfaAdmin();
    const target = await invited(admin.browser);
    await t.call(admin.browser, REVOKE(target.id), {});

    const { rows } = await t.migrator.query('select 1 from public.user_roles where user_id = $1', [target.id]);
    expect(rows).toHaveLength(0);
  });

  test('revoking a second time: 404 NOT_FOUND (unknown or already deleted)', async () => {
    const admin = await mfaAdmin();
    const target = await invited(admin.browser);
    expect((await t.call(admin.browser, REVOKE(target.id), {})).status).toBe(200);

    const response = await t.call(admin.browser, REVOKE(target.id), {});

    expect([response.status, await json(response)]).toMatchObject([404, { code: 'NOT_FOUND' }]);
  });

  test('an unknown id: 404 NOT_FOUND', async () => {
    const admin = await mfaAdmin();
    const response = await t.call(admin.browser, REVOKE('does-not-exist'), {});

    expect([response.status, await json(response)]).toMatchObject([404, { code: 'NOT_FOUND' }]);
  });

  test('the audit row core.account.revoke: target account, actor and request_id; account and row are in the same commit', async () => {
    const admin = await mfaAdmin();
    const target = await invited(admin.browser);

    const response = await t.call(admin.browser, REVOKE(target.id), {});

    expect(response.status).toBe(200);
    expect(await auditRowsFor(requestIdOf(response))).toStrictEqual([
      {
        action: 'core.account.revoke',
        actor_id: admin.userId,
        target_type: 'account',
        target_id: target.id,
        details: {},
      },
    ]);
  });
});

describe('revoking an account that is not invited (RLS safety net, edge cases)', () => {
  test('active: 409 ALREADY_ACTIVE, the account and its session stay', async () => {
    const admin = await mfaAdmin();
    const user = await t.account('user', 'Active Account');

    const response = await t.call(admin.browser, REVOKE(user.userId), {});

    expect([response.status, await json(response)]).toMatchObject([409, { code: 'ALREADY_ACTIVE' }]);
    expect(await userExists(user.userId)).toBe(true);
    expect((await user.browser.get('/api/me')).status).toBe(200);
  });

  test('blocked: 409 ALREADY_ACTIVE, the account keeps existing', async () => {
    const admin = await mfaAdmin();
    const user = await t.account('user', 'Blocked Account');
    expect((await t.call(admin.browser, BLOCK(user.userId), {})).status).toBe(200);

    const response = await t.call(admin.browser, REVOKE(user.userId), {});

    expect([response.status, await json(response)]).toMatchObject([409, { code: 'ALREADY_ACTIVE' }]);
    expect(await userExists(user.userId)).toBe(true);
    expect((await listed(admin.browser, user.email))?.status).toBe('geblokkeerd');
  });

  test('deactivated: 409 ALREADY_ACTIVE, the account keeps existing', async () => {
    const admin = await mfaAdmin();
    const user = await t.account('user', 'Deactivated Account');
    expect((await t.call(admin.browser, DEACTIVATE(user.userId), {})).status).toBe(200);

    const response = await t.call(admin.browser, REVOKE(user.userId), {});

    expect([response.status, await json(response)]).toMatchObject([409, { code: 'ALREADY_ACTIVE' }]);
    expect(await userExists(user.userId)).toBe(true);
  });

  test('a refused revocation (ALREADY_ACTIVE) writes no audit row', async () => {
    const admin = await mfaAdmin();
    const user = await t.account('user', 'No Row');

    const response = await t.call(admin.browser, REVOKE(user.userId), {});

    expect(response.status).toBe(409);
    expect(await auditRowsFor(requestIdOf(response))).toStrictEqual([]);
  });
});

describe('revoking against accepting (races a to d, Test plan of the spec)', () => {
  test('(a) credential first: 409 ALREADY_ACTIVE, the account stays and can sign in', async () => {
    const admin = await mfaAdmin();
    const target = await invited(admin.browser);
    expect((await accept(target.token)).status).toBe(200);

    const response = await t.call(admin.browser, REVOKE(target.id), {});

    expect([response.status, await json(response)]).toMatchObject([409, { code: 'ALREADY_ACTIVE' }]);
    expect(await userExists(target.id)).toBe(true);
    const back = await t.signIn(target.email, NEW_PASSWORD);
    expect((await back.get('/api/me')).status).toBe(200);
  });

  test('(b) revoking first: the token is gone and accepting gives 400, not 500, no account', async () => {
    const admin = await mfaAdmin();
    const target = await invited(admin.browser);
    expect((await t.call(admin.browser, REVOKE(target.id), {})).status).toBe(200);

    expect(await tokenRows(target.token)).toBe(0);
    const response = await accept(target.token);

    expect(response.status).toBe(400);
    expect(await userExists(target.id)).toBe(false);
  });

  test('(c) USER_NOT_FOUND: verification row stays, user gone, then reset-password: 400, not 500', async () => {
    const admin = await mfaAdmin();
    const target = await invited(admin.browser);
    await t.authDb.query('delete from "user" where id = $1', [target.id]);
    expect(await tokenRows(target.token)).toBe(1);

    const response = await accept(target.token);

    expect(response.status).toBe(400);
    expect(await userExists(target.id)).toBe(false);
  });

  test('(d) hook: an open revocation holds the user row; reset-password waits, then 400 INVALID_TOKEN, not 500', async () => {
    const admin = await mfaAdmin();
    const target = await invited(admin.browser);
    const revoking = await t.authDb.connect();
    try {
      await revoking.query('begin');
      await revoking.query('select 1 from "user" where id = $1 for update', [target.id]);
      await revoking.query('delete from "user" where id = $1', [target.id]);

      let settled = false;
      const pending = accept(target.token).finally(() => {
        settled = true;
      });
      await new Promise((resolve) => setTimeout(resolve, 750));
      expect(settled).toBe(false);

      await revoking.query('commit');
      const response = await pending;

      expect([response.status, await json(response)]).toMatchObject([400, { code: 'INVALID_TOKEN' }]);
    } finally {
      await revoking.query('rollback').catch(() => undefined);
      revoking.release();
    }
    expect(await userExists(target.id)).toBe(false);
  });

  test('(e) lock order: a revoke waiting on the reset-token row does not hold the user row lock yet (same order as accept)', async () => {
    const admin = await mfaAdmin();
    const target = await invited(admin.browser);
    // Accept deletes the verification row first and only then takes `for key share` on the user row on a second
    // connection. If revoke locked the user row first (for update), the two would wait on each other without Postgres
    // seeing a deadlock (accept waits in JS), until statement_timeout.
    const holder = await t.authDb.connect();
    let pending: Promise<Response> | undefined;
    try {
      await holder.query('begin');
      await holder.query(
        `select 1 from verification where value = $1 and identifier like 'reset-password:%' for update`,
        [target.id],
      );
      const { rows: pidRows } = await holder.query<{ pid: number }>('select pg_backend_pid() as pid');
      const holderPid = pidRows[0]?.pid;

      pending = t.call(admin.browser, REVOKE(target.id), {});
      // Wait (bounded) until some backend is blocked by the holder: the revoke on the verification row.
      await expect
        .poll(
          async () => {
            const { rows } = await t.migrator.query(
              'select 1 from pg_locks l where not l.granted and $1 = any(pg_blocking_pids(l.pid))',
              [holderPid],
            );
            return rows.length > 0;
          },
          { timeout: 3000, interval: 50 },
        )
        .toBe(true);

      // What accept does while its transaction is open: the user row must still be lockable.
      const probe = await t.migrator
        .query('select 1 from better_auth."user" where id = $1 for key share nowait', [target.id])
        .then(() => 'locked-ok')
        .catch((error: unknown) => (error instanceof Error && 'code' in error ? String(error.code) : 'error'));
      expect(probe).toBe('locked-ok');

      await holder.query('rollback');
      const response = await pending;

      expect([response.status, await json(response)]).toStrictEqual([200, null]);
    } finally {
      await holder.query('rollback').catch(() => undefined);
      holder.release();
      await pending?.catch(() => undefined);
    }
    expect(await userExists(target.id)).toBe(false);
    expect(await tokenRows(target.token)).toBe(0);
  });

  test('accepting and revoking at the same time: either accepting 200 with revoking 409, or accepting 400 with revoking 200; accepting 500 in the remaining window (23503), revoking 200; then the user is gone and there is no half account', async () => {
    const admin = await mfaAdmin();
    const target = await invited(admin.browser);

    const [accepted, revoked] = await Promise.all([accept(target.token), t.call(admin.browser, REVOKE(target.id), {})]);

    const outcome = [accepted.status, revoked.status];
    expect([
      [200, 409],
      [400, 200],
      [500, 200],
    ]).toContainEqual(outcome);
    if (revoked.status === 200) {
      expect(await userExists(target.id)).toBe(false);
      expect(await accountRows(target.id)).toBe(0);
    } else expect(await json(revoked)).toMatchObject({ code: 'ALREADY_ACTIVE' });
  });
});
