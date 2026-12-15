import { sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeEach, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { beginTestDb, createPool, type TestDb, type TestUser } from '../../src/core/api/db/testing.ts';
import { AppError } from '../../src/core/api/errors.ts';
import { createApp } from '../../src/core/api/http/create-app.ts';
import { createRouteKit } from '../../src/core/api/route/kit.ts';
import { defineAuditActions } from '../../src/core/shared/audit.ts';
import { definePermissions } from '../../src/core/shared/can.ts';
import { baseRoles } from '../../src/core/shared/roles.ts';
import { createContracts } from '../../src/core/shared/contract.ts';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { required } from '../auth/harness.ts';

// An app registers its own audit action without changing src/core (spec audit-log AC-30, as for error codes in
// .claude/rules/core.md), and a route that then fails or passes wrong details leaves nothing behind (AC-29, AC-31).
// Real database via the test kit (`pnpm test:db`, ADR 0044); everything rolls back.
// Lives in test/ and not next to the core code: the lint rule rails/process-env does not allow process.env in src/.
const pool = createPool(required('MIGRATOR_DATABASE_URL'));
afterAll(async () => {
  await pool.end();
});

let db: TestDb;
beforeEach(async () => {
  db = await beginTestDb(pool);
});
afterEach(async () => {
  await db.rollback();
});

const permissions = definePermissions(baseRoles, { 'notes:write': { roles: ['user', 'admin'] } });
const { defineContract } = createContracts(permissions);
const audit = defineAuditActions({
  'note.archive': { target: 'note', details: z.object({ reason: z.string() }) },
});
const { defineRoute } = createRouteKit({ permissions, audit });

type Loose = (action: string, targetId: string, details: object) => Promise<void>;
const input = z.object({ id: z.string() }).strict();
const output = z.null();
const contractFor = (path: `/${string}`) =>
  defineContract({ method: 'POST', path, input, output, permission: 'notes:write' });

const archive = defineRoute(contractFor('/notes/archive'), async ({ input: { id }, audit: record }) => {
  await record('note.archive', id, { reason: 'duplicate' });
  return null;
});
const failAfter = defineRoute(contractFor('/notes/fail-after'), async ({ input: { id }, audit: record }) => {
  await record('note.archive', id, { reason: 'duplicate' });
  throw new AppError('INTERNAL_ERROR');
});
// An effect of the route (assigning a role) followed by an audit row with an extra key: everything rolls back.
const badDetails = defineRoute(contractFor('/notes/bad-details'), async ({ input: { id }, tx, audit: record }) => {
  await tx.execute(sql`select app.assign_role(${id}, 'admin')`);
  const loose = unsafeCast<Loose>(record, 'test: details outside the schema of the registration');
  await loose('note.archive', id, { reason: 'duplicate', extra: 'x' });
  return null;
});
// Valid according to zod, but the target ID falls outside the pattern of the CHECK: 23514, not translated, so INTERNAL_ERROR.
const badTarget = defineRoute(contractFor('/notes/bad-target'), async ({ audit: record }) => {
  await record('note.archive', 'a@b', { reason: 'duplicate' });
  return null;
});

const routes = [archive, failAfter, badDetails, badTarget];

function post(
  user: TestUser,
  path: string,
  call: { readonly id: string; readonly headers?: Record<string, string> },
): Promise<Response> {
  const app = createApp({ appOrigin: 'http://localhost:5173', auth: user.auth, withUser: db.withUser, routes });
  return app.fetch(
    new Request(`http://localhost/api${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin', ...call.headers },
      body: JSON.stringify({ id: call.id }),
    }),
  );
}

const row = z
  .object({
    actor_id: z.string().nullable(),
    action: z.string(),
    target_type: z.string().nullable(),
    target_id: z.string().nullable(),
    request_id: z.string().nullable(),
    details: z.record(z.string(), z.unknown()),
  })
  .strict();

// The rows of one request, read as admin with MFA (policy audit_log_select_admin).
async function rowsOf(requestId: string | null) {
  const reader = await db.asUser('admin');
  return db.withUser(reader.actor, async (tx) => {
    const { rows } = await tx.execute(
      sql`select actor_id, action, target_type, target_id, request_id, details from app.audit_log where request_id = ${requestId} order by id`,
    );
    return rows.map((value) => row.parse(value));
  });
}

describe('an app registers its own audit action (audit/AC-30)', () => {
  test('ctx.audit writes a row with the actor of the session and the request_id of the response', async () => {
    const user = await db.asUser('user');
    const response = await post(user, '/notes/archive', { id: 'n-42' });
    const requestId = response.headers.get('x-request-id');

    expect(response.status).toBe(200);
    expect(requestId).not.toBeNull();
    expect(await rowsOf(requestId)).toStrictEqual([
      {
        actor_id: user.actor.userId,
        action: 'note.archive',
        target_type: 'note',
        target_id: 'n-42',
        request_id: requestId,
        details: { reason: 'duplicate' },
      },
    ]);
  });

  test('an X-Request-Id from the client does not end up in the row', async () => {
    const user = await db.asUser('user');
    const response = await post(user, '/notes/archive', {
      id: 'n-43',
      headers: { 'X-Request-Id': 'forged-by-client' },
    });

    expect(await rowsOf('forged-by-client')).toStrictEqual([]);
    expect(await rowsOf(response.headers.get('x-request-id'))).toHaveLength(1);
  });
});

describe('a route that fails leaves no row behind (audit/AC-29, audit/AC-31)', () => {
  test('ctx.audit and then an error: 500 INTERNAL_ERROR and no row', async () => {
    const user = await db.asUser('user');
    const response = await post(user, '/notes/fail-after', { id: 'n-44' });

    expect([response.status, await response.json()]).toMatchObject([500, { code: 'INTERNAL_ERROR' }]);
    expect(await rowsOf(response.headers.get('x-request-id'))).toStrictEqual([]);
  });

  test('details with an extra key: 500 INTERNAL_ERROR, no row and the effect of the route rolls back', async () => {
    const admin = await db.asUser('admin');
    const target = await db.asUser('user');
    const response = await post(admin, '/notes/bad-details', { id: target.actor.userId });

    expect([response.status, await response.json()]).toMatchObject([500, { code: 'INTERNAL_ERROR' }]);
    expect(await rowsOf(response.headers.get('x-request-id'))).toStrictEqual([]);
    const roles = await db.withUser(admin.actor, async (tx) => {
      const { rows } = await tx.execute(sql`select role from public.user_roles where user_id = ${target.actor.userId}`);
      return rows.map((value) => z.object({ role: z.string() }).parse(value).role);
    });
    expect(roles).toStrictEqual(['user']);
  });

  test('a target ID that the database refuses (23514): 500 INTERNAL_ERROR and no row', async () => {
    const user = await db.asUser('user');
    const response = await post(user, '/notes/bad-target', { id: 'x' });

    expect([response.status, await response.json()]).toMatchObject([500, { code: 'INTERNAL_ERROR' }]);
    expect(await rowsOf(response.headers.get('x-request-id'))).toStrictEqual([]);
  });
});
