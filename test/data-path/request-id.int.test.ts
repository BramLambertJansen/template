import { sql } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, afterEach, beforeEach, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { beginTestDb, createPool, createWithUser, type TestDb } from '../../src/core/api/db/testing.ts';
import { createApp } from '../../src/core/api/http/create-app.ts';
import { createRouteKit } from '../../src/core/api/route/kit.ts';
import { defineAuditActions } from '../../src/core/shared/audit.ts';
import { definePermissions } from '../../src/core/shared/can.ts';
import { baseRoles } from '../../src/core/shared/roles.ts';
import { createContracts } from '../../src/core/shared/contract.ts';
import { UserId } from '../../src/core/shared/ids.ts';
import { required } from '../auth/harness.ts';

// requestId in the database (spec audit-log, part A, AC-1 to AC-3): withUser() sets app.request_id with is_local = true,
// so the value disappears at commit, also behind a pooler in transaction mode. Only via `pnpm test:db` (ADR 0044).
const actor = (name: string) => ({ userId: UserId.parse(name), sessionStrength: 'password' }) as const;
const idOf = z.object({ id: z.string().nullable() });
const READ_ID = "select nullif(current_setting('app.request_id', true), '') as id";

const targets = [
  { name: 'direct', url: required('DATABASE_URL') },
  { name: 'via PgBouncer (transaction mode)', url: required('POOLER_DATABASE_URL') },
];

describe.each(targets)('app.request_id in withUser, $name', ({ url }) => {
  // One connection: the second call reuses the same session, so a leak would be visible.
  const pool = new pg.Pool({ connectionString: url, max: 1 });
  const withUser = createWithUser(pool);
  afterAll(async () => {
    await pool.end();
  });

  const seenIn = (name: string, requestId: string) =>
    withUser(actor(name), async (tx) => idOf.parse((await tx.execute(sql.raw(READ_ID))).rows[0]).id, { requestId });

  test('audit/AC-1: the work sees the requestId that withUser received', async () => {
    expect(await seenIn('user-rid', 'R-first')).toBe('R-first');
  });

  test('audit/AC-3: two consecutive calls on the same connection each see their own requestId', async () => {
    expect(await seenIn('user-a', 'R1')).toBe('R1');
    expect(await seenIn('user-b', 'R2')).toBe('R2');
  });

  test('audit/AC-3: after the commit the requestId is gone on the connection (is_local)', async () => {
    await seenIn('user-c', 'R-leak');

    expect(idOf.parse((await pool.query(READ_ID)).rows[0]).id).toBeNull();
  });

  test('audit/AC-3: after an error in the work the requestId is gone too', async () => {
    await expect(
      withUser(
        actor('user-d'),
        async (tx) => {
          await tx.execute(sql`select 1`);
          throw new Error('work fails');
        },
        { requestId: 'R-error' },
      ),
    ).rejects.toThrow('work fails');

    expect(idOf.parse((await pool.query(READ_ID)).rows[0]).id).toBeNull();
  });

  test('audit/AC-1: the rate-limit transaction and the route transaction see the requestId too', async () => {
    const seen = await withUser(
      actor('user-e'),
      async (tx) => idOf.parse((await tx.execute(sql.raw(READ_ID))).rows[0]).id,
      { requestId: 'R-limit', rateLimit: { bucket: 'read', windowSeconds: 60, max: 100 } },
    );

    expect(seen).toBe('R-limit');
  });
});

describe('concurrent requests (direct)', () => {
  test('40 parallel calls each see their own requestId', async () => {
    const pool = createPool(required('DATABASE_URL'));
    const withUser = createWithUser(pool);
    try {
      const seen = await Promise.all(
        Array.from({ length: 40 }, (_, i) =>
          withUser(
            actor(`user-${String(i)}`),
            async (tx) => {
              await tx.execute(sql`select pg_sleep(random() * 0.02)`);
              return idOf.parse((await tx.execute(sql.raw(READ_ID))).rows[0]).id;
            },
            { requestId: `R-${String(i)}` },
          ),
        ),
      );

      expect(seen).toStrictEqual(Array.from({ length: 40 }, (_, i) => `R-${String(i)}`));
    } finally {
      await pool.end();
    }
  });
});

describe('createApp: the requestId is the server one (audit/AC-2)', () => {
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

  const permissions = definePermissions(baseRoles, { 'notes:read': { roles: ['user', 'admin'] } });
  const { defineContract } = createContracts(permissions);
  const { defineRoute } = createRouteKit({ permissions, audit: defineAuditActions({}) });
  const whoAmI = defineRoute(
    defineContract({
      method: 'POST',
      path: '/request-id',
      input: z.object({}).strict(),
      output: z.object({ id: z.string().nullable() }).strict(),
      permission: 'notes:read',
    }),
    async ({ tx }) => idOf.parse((await tx.execute(sql.raw(READ_ID))).rows[0]),
  );

  test('with a forged X-Request-Id: app.request_id is the X-Request-Id of the response', async () => {
    const user = await db.asUser('user');
    const app = createApp({
      appOrigin: 'http://localhost:5173',
      auth: user.auth,
      withUser: db.withUser,
      routes: [whoAmI],
    });
    const response = await app.fetch(
      new Request('http://localhost/api/request-id', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'sec-fetch-site': 'same-origin',
          'X-Request-Id': 'forged-by-client',
        },
        body: '{}',
      }),
    );
    const { id } = idOf.parse(await response.json());

    expect(response.status).toBe(200);
    expect(id).not.toBe('forged-by-client');
    expect(id).not.toBeNull();
    expect(id).toBe(response.headers.get('x-request-id'));
  });
});
