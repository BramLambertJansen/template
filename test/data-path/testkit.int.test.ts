import { sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeEach, describe, expect, test } from 'vitest';
import { beginTestDb, createPool, type TestDb } from '../../src/core/api/db/testing.ts';
import { AppError } from '../../src/core/api/errors.ts';
import { createFileService } from '../../src/core/api/storage/index.ts';
import { buildApp } from '../../src/api/app.ts';
import type { AppServices } from '../../src/api/services.ts';
import { APP_ORIGIN, required } from '../auth/harness.ts';

// Test kit (framework §4, ADR 0042): one transaction per test, a savepoint per withUser call, everything rolls back.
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

const ownRole = (tx: Parameters<Parameters<TestDb['withUser']>[1]>[0]) =>
  tx.execute<{ role: string }>(sql`select role from public.user_roles`).then(({ rows }) => rows.map((row) => row.role));

describe('beginTestDb', () => {
  test('asUser creates a user with a role; withUser sees only its own row via RLS', async () => {
    const user = await db.asUser('user');
    await db.asUser('user');

    const seen = await db.withUser(user.actor, async (tx, actorRole) => ({ actorRole, rows: await ownRole(tx) }));
    expect(seen).toStrictEqual({ actorRole: { role: 'user' }, rows: ['user'] });
  });

  test('asUser(null): a user without a role', async () => {
    const nobody = await db.asUser(null);

    expect(await db.withUser(nobody.actor, (_tx, actorRole) => Promise.resolve(actorRole))).toStrictEqual({
      role: null,
    });
  });

  test('an error rolls back only its own savepoint; the test continues with a clean actor', async () => {
    const admin = await db.asUser('admin');
    const user = await db.asUser('user');

    // A user cannot make themselves admin: FORBIDDEN, translated as in withUser.
    const denied = db.withUser(user.actor, (tx) =>
      tx.execute(sql`select app.assign_role(${user.actor.userId}, 'admin')`),
    );
    await expect(denied).rejects.toBeInstanceOf(AppError);
    await expect(denied).rejects.toMatchObject({ code: 'FORBIDDEN' });

    // Afterwards the transaction still works, and the admin's write is visible to the next call.
    await db.withUser(admin.actor, (tx) => tx.execute(sql`select app.assign_role(${user.actor.userId}, 'admin')`));
    expect(await db.withUser(user.actor, ownRole)).toStrictEqual(['admin']);
  });

  test('after every call the role and actor are reset', async () => {
    const user = await db.asUser('user');
    await db.withUser(user.actor, ownRole);

    // A second call would fail on the leak check (current_user = session_user) if the role had stayed set.
    const settings = await db.withUser(user.actor, async (tx) => {
      const { rows } = await tx.execute<{ id: string | null }>(sql`select app.current_user_id() as id`);
      return rows[0]?.id;
    });
    expect(settings).toBe(user.actor.userId);
  });

  test('nothing remains after rollback', async () => {
    const user = await db.asUser('user');
    await db.rollback();
    db = await beginTestDb(pool);
    const other = await db.asUser('admin');

    const ids = await db.withUser(other.actor, async (tx) => {
      const { rows } = await tx.execute<{ user_id: string }>(sql`select user_id from public.user_roles`);
      return rows.map((row) => row.user_id);
    });
    expect(ids).not.toContain(user.actor.userId);
  });
});

// GET /api/me uses no services; buildApp does require them (since the account routes).
const notUsed = () => Promise.reject(new Error('not used in this test'));
const unusedServices: AppServices = {
  invitations: { invite: notUsed, reinvite: notUsed, revoke: notUsed, sendResetLink: notUsed },
  profile: { rename: notUsed, confirmEmail: notUsed },
  sessions: { list: notUsed, revoke: notUsed, revokeOthers: notUsed, revokeAll: notUsed },
  // Spec bestandsopslag: ctx.services.files; as a spread of a literal, so this compiles before and after AppServices.files.
  ...{ files: createFileService(undefined) },
};

describe('test kit with createApp: the whole pipeline against the real database, without a Better Auth session', () => {
  const me = (user: Awaited<ReturnType<TestDb['asUser']>>) =>
    buildApp({ appOrigin: APP_ORIGIN, auth: user.auth, withUser: db.withUser, services: unusedServices }).fetch(
      new Request(`${APP_ORIGIN}/api/me`),
    );

  test('admin with MFA: 200 with role admin', async () => {
    const admin = await db.asUser('admin', { name: 'Test Admin' });
    const response = await me(admin);

    expect(response.status).toBe(200);
    expect(await response.json()).toStrictEqual({
      id: admin.actor.userId,
      name: 'Test Admin',
      email: admin.email,
      role: 'admin',
      twoFactor: false,
      staySignedIn: false,
    });
  });

  test('admin without MFA: 403 MFA_REQUIRED', async () => {
    const admin = await db.asUser('admin', { sessionStrength: 'password' });
    const response = await me(admin);

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: 'MFA_REQUIRED' });
  });
});
