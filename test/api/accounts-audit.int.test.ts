import { afterAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { accountContracts } from '../../src/shared/account.ts';
import { uniqueEmail, type Browser } from '../auth/harness.ts';
import { createAccountTestApp, json } from './account-harness.ts';

const { inviteContract } = accountContracts;

// Audit rows of the account routes (spec audit-log, part C, AC-22 to AC-27): invite, reinvite, block and unblock write
// their row in the transaction of the route, with the request_id of the response; a refused action leaves nothing
// behind. Real database, Better Auth and Mailpit (`pnpm test:db`). The spec names src/api/routes/accounts.int.test.ts;
// the harness of the account routes is in test/api, so this file sits next to its siblings.
// Reading app.audit_log happens as app_definer (policy audit_log_definer_select) via the migrator connection.
const t = createAccountTestApp();
afterAll(async () => {
  await t.close();
});

const auditRow = z
  .object({
    action: z.string(),
    actor_id: z.string().nullable(),
    target_type: z.string().nullable(),
    target_id: z.string().nullable(),
    details: z.record(z.string(), z.unknown()),
    request_id: z.string().nullable(),
  })
  .strict();

async function rowsFor(requestId: string) {
  const client = await t.migrator.connect();
  try {
    await client.query('begin');
    await client.query('set local role app_definer');
    const { rows } = await client.query(
      'select action, actor_id, target_type, target_id, details, request_id from app.audit_log where request_id = $1 order by action',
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

async function mfaAdmin(name = 'Admin') {
  const admin = await t.account('admin', name);
  await t.enableTotp(admin.browser);
  return admin;
}

const INVITE = 'POST /api/accounts/invite';
const REINVITE = (id: string) => `POST /api/accounts/${id}/reinvite`;
const BLOCK = (id: string) => `POST /api/accounts/${id}/block`;
const UNBLOCK = (id: string) => `POST /api/accounts/${id}/unblock`;

async function invite(admin: Browser, email = uniqueEmail('audit-invite')) {
  const response = await t.call(admin, INVITE, { name: 'Invitee', email, role: 'user' });
  expect(response.status).toBe(200);
  return { id: inviteContract.output.parse(await json(response)).id, email, requestId: requestIdOf(response) };
}

describe('inviting (audit/AC-22, audit/AC-23)', () => {
  test('writes core.account.invite and core.role.assign with the id from the response, the actor and the request_id', async () => {
    const admin = await mfaAdmin();
    const invited = await invite(admin.browser);

    expect(await rowsFor(invited.requestId)).toStrictEqual([
      {
        action: 'core.account.invite',
        actor_id: admin.userId,
        target_type: 'account',
        target_id: invited.id,
        details: {},
        request_id: invited.requestId,
      },
      {
        action: 'core.role.assign',
        actor_id: admin.userId,
        target_type: 'account',
        target_id: invited.id,
        details: { role: 'user' },
        request_id: invited.requestId,
      },
    ]);
  });

  test('an existing email address (ALREADY_EXISTS) writes no row', async () => {
    const admin = await mfaAdmin();
    const first = await invite(admin.browser);
    const again = await t.call(admin.browser, INVITE, { name: 'Twice', email: first.email, role: 'user' });

    expect([again.status, await json(again)]).toMatchObject([409, { code: 'ALREADY_EXISTS' }]);
    expect(await rowsFor(requestIdOf(again))).toStrictEqual([]);
  });
});

describe('inviting again (audit/AC-24)', () => {
  test('writes one core.account.reinvite with the target account and the actor', async () => {
    const admin = await mfaAdmin();
    const invited = await invite(admin.browser);
    const response = await t.call(admin.browser, REINVITE(invited.id), {});

    expect([response.status, await json(response)]).toStrictEqual([200, null]);
    expect(await rowsFor(requestIdOf(response))).toStrictEqual([
      {
        action: 'core.account.reinvite',
        actor_id: admin.userId,
        target_type: 'account',
        target_id: invited.id,
        details: {},
        request_id: requestIdOf(response),
      },
    ]);
  });

  test('an unknown ID (NOT_FOUND) writes no row', async () => {
    const admin = await mfaAdmin();
    const response = await t.call(admin.browser, REINVITE('does-not-exist'), {});

    expect([response.status, await json(response)]).toMatchObject([404, { code: 'NOT_FOUND' }]);
    expect(await rowsFor(requestIdOf(response))).toStrictEqual([]);
  });

  test('an active account (ALREADY_ACTIVE) writes no row', async () => {
    const admin = await mfaAdmin();
    const active = await t.account('user', 'Already Active');
    const response = await t.call(admin.browser, REINVITE(active.userId), {});

    expect([response.status, await json(response)]).toMatchObject([409, { code: 'ALREADY_ACTIVE' }]);
    expect(await rowsFor(requestIdOf(response))).toStrictEqual([]);
  });
});

describe('blocking and unblocking (audit/AC-25)', () => {
  const entry = (action: string, who: { actor: string; target: string; requestId: string }) => ({
    action,
    actor_id: who.actor,
    target_type: 'account',
    target_id: who.target,
    details: {},
    request_id: who.requestId,
  });

  test('one row per real change, with the request_id of the response', async () => {
    const admin = await mfaAdmin();
    const user = await t.account('user', 'To Be Blocked');
    const calls = [
      { route: BLOCK(user.userId), expected: ['core.account.block'] },
      { route: BLOCK(user.userId), expected: [] },
      { route: UNBLOCK(user.userId), expected: ['core.account.unblock'] },
      { route: UNBLOCK(user.userId), expected: [] },
    ];

    for (const { route, expected } of calls) {
      const response = await t.call(admin.browser, route, {});
      expect(response.status).toBe(200);
      expect(await rowsFor(requestIdOf(response))).toStrictEqual(
        expected.map((action) =>
          entry(action, { actor: admin.userId, target: user.userId, requestId: requestIdOf(response) }),
        ),
      );
    }
  });

  test('unblocking an account that was not blocked writes nothing', async () => {
    const admin = await mfaAdmin();
    const user = await t.account('user', 'Never Blocked');
    const response = await t.call(admin.browser, UNBLOCK(user.userId), {});

    expect(response.status).toBe(200);
    expect(await rowsFor(requestIdOf(response))).toStrictEqual([]);
  });

  test('blocking yourself (OWN_ACCOUNT) writes no row', async () => {
    const admin = await mfaAdmin();
    const response = await t.call(admin.browser, BLOCK(admin.userId), {});

    expect([response.status, await json(response)]).toMatchObject([409, { code: 'OWN_ACCOUNT' }]);
    expect(await rowsFor(requestIdOf(response))).toStrictEqual([]);
  });

  test('two admins block each other at the same time: only the successful block has a row, the other is refused without a row', async () => {
    const [a, b] = [await mfaAdmin('Race A'), await mfaAdmin('Race B')];
    const { rows } = await t.migrator.query<{ user_id: string }>(
      "select user_id from public.user_roles where role = 'admin' and user_id not in ($1, $2)",
      [a.userId, b.userId],
    );
    for (const row of rows) await t.migrator.query("select app.assign_role($1, 'user')", [row.user_id]);

    const responses = await Promise.all([
      t.call(a.browser, BLOCK(b.userId), {}),
      t.call(b.browser, BLOCK(a.userId), {}),
    ]);

    const outcomes = await Promise.all(
      responses.map(async (response) => ({ status: response.status, rows: await rowsFor(requestIdOf(response)) })),
    );
    expect(outcomes.filter((outcome) => outcome.status === 200).map((outcome) => outcome.rows.length)).toStrictEqual([
      1,
    ]);
    expect(outcomes.filter((outcome) => outcome.status !== 200).map((outcome) => outcome.rows)).toStrictEqual([[]]);
  });
});

describe('an X-Request-Id from the client (audit/AC-26)', () => {
  test('ends up in no audit row of invite, reinvite, block and unblock', async () => {
    const admin = await mfaAdmin();
    const user = await t.account('user', 'Forged');
    const forged = (name: string) => ({ 'X-Request-Id': `forged-${name}-${crypto.randomUUID()}` });
    const withForged = async (route: string, body: unknown, name: string) => {
      const headers = forged(name);
      const response = await t.callWith(admin.browser, route, { body, headers });
      return { response, forgedId: headers['X-Request-Id'] };
    };
    const calls = [
      await withForged(INVITE, { name: 'Forged', email: uniqueEmail('audit-forged'), role: 'user' }, 'invite'),
      await withForged(BLOCK(user.userId), {}, 'block'),
      await withForged(UNBLOCK(user.userId), {}, 'unblock'),
    ];
    const invited = await invite(admin.browser);
    calls.push(await withForged(REINVITE(invited.id), {}, 'reinvite'));

    for (const { response, forgedId } of calls) {
      expect(response.status).toBe(200);
      expect(requestIdOf(response)).not.toBe(forgedId);
      expect(await rowsFor(forgedId)).toStrictEqual([]);
      expect((await rowsFor(requestIdOf(response))).length).toBeGreaterThan(0);
    }
  });
});

describe('forbidden roles (audit/AC-27): no row', () => {
  const routes = [
    ['invite', () => INVITE, { name: 'X', email: 'x@example.test', role: 'user' }],
    ['reinvite', (id: string) => REINVITE(id), {}],
    ['block', (id: string) => BLOCK(id), {}],
    ['unblock', (id: string) => UNBLOCK(id), {}],
  ] as const;

  test.each(routes)(
    '%s: user gets FORBIDDEN, admin without MFA MFA_REQUIRED, both without a row',
    async (_, route, body) => {
      const victim = await t.account('user', 'Victim');
      const user = await t.account('user', 'Ordinary User');
      const admin = await t.account('admin', 'Without MFA');
      const forUser = await t.call(user.browser, route(victim.userId), body);
      const forAdmin = await t.call(admin.browser, route(victim.userId), body);

      expect([forUser.status, await json(forUser)]).toMatchObject([403, { code: 'FORBIDDEN' }]);
      expect([forAdmin.status, await json(forAdmin)]).toMatchObject([403, { code: 'MFA_REQUIRED' }]);
      expect(await rowsFor(requestIdOf(forUser))).toStrictEqual([]);
      expect(await rowsFor(requestIdOf(forAdmin))).toStrictEqual([]);
    },
  );
});
