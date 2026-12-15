import { sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { beginTestDb, createPool, createWithUser, type TestDb, type TestUser } from '../../src/core/api/db/testing.ts';
import { createApp } from '../../src/core/api/http/create-app.ts';
import { createRouteKit } from '../../src/core/api/route/kit.ts';
import { defineAuditActions } from '../../src/core/shared/audit.ts';
import { definePermissions } from '../../src/core/shared/can.ts';
import { createContracts } from '../../src/core/shared/contract.ts';
import { UserId } from '../../src/core/shared/ids.ts';
import { defineRoles } from '../../src/core/shared/roles.ts';
import { required } from './harness.ts';
import {
  addAccount,
  cleanupTestRoles,
  migratorPool,
  reasonOf,
  registerTestRoles,
  uniqueId,
} from './role-register-harness.ts';

// Spec rollenregister (ST-16): an app adds roles without changing core. Routes via the test kit (`asUser`), real
// createApp and withUser, against the real database (`pnpm test:db`). Test register: planner (no admin), eigenaar (admin),
// toezicht (admin). Test table: eigenaar has accounts:read and accounts:manage, toezicht and planner me:read.
// The roles are committed (the test kit only sees them that way) and are cleaned up in beforeAll and afterAll (idempotent);
// `spook` is in app.roles but not in the register (AC-12).
const GHOST = 'spook';
const migrator = migratorPool();
const pool = createPool(required('MIGRATOR_DATABASE_URL'));
const apiPool = createPool(required('DATABASE_URL'));
const withApiUser = createWithUser(apiPool);

beforeAll(async () => {
  await cleanupTestRoles(migrator, ['planner', 'eigenaar', 'toezicht', GHOST]);
  await registerTestRoles(migrator);
  await migrator.query('select app.register_role($1, false)', [GHOST]);
});
afterAll(async () => {
  try {
    await cleanupTestRoles(migrator, ['planner', 'eigenaar', 'toezicht', GHOST]);
  } finally {
    await Promise.all([migrator.end(), pool.end(), apiPool.end()]);
  }
});

// The register and the routes of the app in miniature; `plannerBeheer` sets the flag of planner in the code (AC-16).
function kit(plannerBeheer: boolean) {
  const register = defineRoles({
    planner: { beheer: plannerBeheer },
    eigenaar: { beheer: true },
    toezicht: { beheer: true },
  });
  const permissions = definePermissions(register, {
    'me:read': { roles: ['planner', 'toezicht'] },
    'accounts:read': { roles: ['eigenaar'] },
    'accounts:manage': { roles: ['eigenaar'] },
  });
  const { defineContract } = createContracts(permissions);
  const { defineRoute } = createRouteKit({ permissions, audit: defineAuditActions({}) });
  const input = z.object({}).strict();
  const output = z.object({ ok: z.literal(true) }).strict();
  const handler = () => Promise.resolve({ ok: true as const });
  const routes = [
    defineRoute(
      defineContract({ method: 'GET', path: '/roles/app-use', input, output, permission: 'app.use' }),
      handler,
    ),
    defineRoute(
      defineContract({ method: 'GET', path: '/roles/me-read', input, output, permission: 'me:read' }),
      handler,
    ),
    defineRoute(
      defineContract({ method: 'GET', path: '/roles/accounts-read', input, output, permission: 'accounts:read' }),
      handler,
    ),
    defineRoute(
      defineContract({ method: 'GET', path: '/roles/accounts-manage', input, output, permission: 'accounts:manage' }),
      handler,
    ),
  ];
  return { register, routes };
}

const PATHS = {
  'app.use': '/roles/app-use',
  'me:read': '/roles/me-read',
  'accounts:read': '/roles/accounts-read',
  'accounts:manage': '/roles/accounts-manage',
} as const;

type Outcome = readonly [number, string];

async function call(user: TestUser, path: string, plannerBeheer = false): Promise<Outcome> {
  const { register, routes } = kit(plannerBeheer);
  const app = createApp({
    appOrigin: 'http://localhost:5173',
    roles: register,
    auth: user.auth,
    withUser: db.withUser,
    routes,
  });
  const response = await app.fetch(
    new Request(`http://localhost/api${path}`, { method: 'GET', headers: { 'sec-fetch-site': 'same-origin' } }),
  );
  const body = z
    .object({ code: z.string().optional() })
    .loose()
    .parse(await response.json());
  return [response.status, body.code ?? 'OK'];
}

let db: TestDb;
beforeEach(async () => {
  db = await beginTestDb(pool);
});
afterEach(async () => {
  await db.rollback();
});

async function isMfaAdmin(user: TestUser): Promise<unknown> {
  return db.withUser(user.actor, async (tx) => {
    const { rows } = await tx.execute<{ ok: boolean }>(sql`select app.is_mfa_admin() as ok`);
    return rows[0]?.ok;
  });
}

describe('routes with a role register of the app', () => {
  test('rollenregister/AC-2: planner (asUser): app.use and me:read succeed, the rest is 403 FORBIDDEN', async () => {
    const planner = await db.asUser('planner');

    expect([
      await call(planner, PATHS['app.use']),
      await call(planner, PATHS['me:read']),
      await call(planner, PATHS['accounts:read']),
      await call(planner, PATHS['accounts:manage']),
    ]).toStrictEqual([
      [200, 'OK'],
      [200, 'OK'],
      [403, 'FORBIDDEN'],
      [403, 'FORBIDDEN'],
    ]);
  });

  test('rollenregister/AC-2: an admin role without the permission (toezicht with mfa) is FORBIDDEN on accounts:read and accounts:manage', async () => {
    const toezicht = await db.asUser('toezicht');

    expect([
      await call(toezicht, PATHS['me:read']),
      await call(toezicht, PATHS['accounts:read']),
      await call(toezicht, PATHS['accounts:manage']),
    ]).toStrictEqual([
      [200, 'OK'],
      [403, 'FORBIDDEN'],
      [403, 'FORBIDDEN'],
    ]);
  });

  test('rollenregister/AC-2: eigenaar with mfa (the default strength for an admin role): accounts:read and accounts:manage succeed, me:read is FORBIDDEN', async () => {
    const eigenaar = await db.asUser('eigenaar');

    expect(eigenaar.actor.sessionStrength).toBe('mfa');
    expect([
      await call(eigenaar, PATHS['accounts:read']),
      await call(eigenaar, PATHS['accounts:manage']),
      await call(eigenaar, PATHS['me:read']),
    ]).toStrictEqual([
      [200, 'OK'],
      [200, 'OK'],
      [403, 'FORBIDDEN'],
    ]);
  });

  test('rollenregister/AC-2: planner is a password session by default (no admin, no mfa needed)', async () => {
    const planner = await db.asUser('planner');

    expect(planner.actor.sessionStrength).toBe('password');
  });

  test('rollenregister/AC-3: eigenaar with a password session: every allowed route is 403 MFA_REQUIRED, app.use too', async () => {
    const eigenaar = await db.asUser('eigenaar', { sessionStrength: 'password' });

    expect([
      await call(eigenaar, PATHS['app.use']),
      await call(eigenaar, PATHS['accounts:read']),
      await call(eigenaar, PATHS['accounts:manage']),
      await call(eigenaar, PATHS['me:read']),
    ]).toStrictEqual([
      [403, 'MFA_REQUIRED'],
      [403, 'MFA_REQUIRED'],
      [403, 'MFA_REQUIRED'],
      [403, 'FORBIDDEN'],
    ]);
  });

  test('rollenregister/AC-3: app.is_mfa_admin() is false with password and true with mfa for eigenaar', async () => {
    const withPassword = await db.asUser('eigenaar', { sessionStrength: 'password' });
    const withMfa = await db.asUser('eigenaar', { sessionStrength: 'mfa' });

    expect([await isMfaAdmin(withPassword), await isMfaAdmin(withMfa)]).toStrictEqual([false, true]);
  });

  test('rollenregister/AC-3: planner is never is_mfa_admin, not even with mfa', async () => {
    const planner = await db.asUser('planner', { sessionStrength: 'mfa' });
    const beheer = await db.asUser('toezicht', { sessionStrength: 'mfa' });

    expect([await isMfaAdmin(planner), await isMfaAdmin(beheer)]).toStrictEqual([false, true]);
  });

  test('rollenregister/AC-12: a role in app.roles that is not in the register is 403 FORBIDDEN on every route, app.use too', async () => {
    const ghostPassword = await db.asUser(GHOST, { sessionStrength: 'password' });
    const ghostMfa = await db.asUser(GHOST, { sessionStrength: 'mfa' });
    const outcomes: Outcome[] = [];

    for (const user of [ghostPassword, ghostMfa]) {
      for (const path of Object.values(PATHS)) outcomes.push(await call(user, path));
    }

    expect(outcomes).toStrictEqual(Array.from({ length: 8 }, () => [403, 'FORBIDDEN']));
  });

  test('rollenregister/AC-12: a user without a row in user_roles is still 403 FORBIDDEN', async () => {
    const nobody = await db.asUser(null);

    expect(await call(nobody, PATHS['app.use'])).toStrictEqual([403, 'FORBIDDEN']);
  });
});

describe('the admin flag changes along with the register', () => {
  test('rollenregister/AC-16: if planner becomes an admin role, a password session is 403 MFA_REQUIRED and an mfa session 200, also for the database', async () => {
    await migrator.query("select app.register_role('planner', true)");
    try {
      const password = await db.asUser('planner', { sessionStrength: 'password' });
      const mfa = await db.asUser('planner', { sessionStrength: 'mfa' });

      expect([
        await call(password, PATHS['app.use'], true),
        await call(password, PATHS['me:read'], true),
        await call(mfa, PATHS['me:read'], true),
      ]).toStrictEqual([
        [403, 'MFA_REQUIRED'],
        [403, 'MFA_REQUIRED'],
        [200, 'OK'],
      ]);
      expect([await isMfaAdmin(password), await isMfaAdmin(mfa)]).toStrictEqual([false, true]);
    } finally {
      await migrator.query("select app.register_role('planner', false)");
    }
  });

  test('rollenregister/AC-16: if eigenaar stops being an admin role, an mfa session keeps only the permissions of the role and the database refuses account management', async () => {
    await migrator.query("select app.register_role('eigenaar', false)");
    try {
      const eigenaar = await db.asUser('eigenaar', { sessionStrength: 'mfa' });
      // One after the other, not at the same time: the test kit has one connection, and a refused call next to a running query
      // makes that query end up in an aborted transaction.
      expect(await isMfaAdmin(eigenaar)).toBe(false);
      const assign = db.withUser(eigenaar.actor, async (tx) => {
        await tx.execute(sql`select app.assign_role(${eigenaar.actor.userId}, 'user')`);
      });
      await expect(assign).rejects.toMatchObject({ code: 'FORBIDDEN' });
    } finally {
      await migrator.query("select app.register_role('eigenaar', true)");
    }
  });
});

// AC-4 and AC-5 with the real withUser and committed accounts: set_account_blocked requires an account with a password, and
// the test kit cannot create one. The form per function is in db/tests/roles.sql.
describe('account management is for admin roles with mfa (database)', () => {
  const eig = UserId.parse(uniqueId('roles-eig'));
  const pl = UserId.parse(uniqueId('roles-pl'));
  const tgt = UserId.parse(uniqueId('roles-tgt'));
  beforeAll(async () => {
    await addAccount(migrator, eig, { role: 'eigenaar' });
    await addAccount(migrator, pl, { role: 'planner' });
    await addAccount(migrator, tgt, { role: 'user' });
  });

  test('rollenregister/AC-4: eigenaar with mfa: assign_role and set_account_blocked succeed and app.audit_log is readable', async () => {
    const blocked = await withApiUser({ userId: eig, sessionStrength: 'mfa' }, async (tx) => {
      await tx.execute(sql`select app.assign_role(${tgt}, 'user')`);
      await tx.execute(sql`select app.set_account_blocked(${tgt}, true)`);
      const { rows } = await tx.execute<{ n: number }>(
        sql`select count(*)::integer as n from app.audit_log where action = 'core.account.block' and target_id = ${tgt} and actor_id = ${eig}`,
      );
      await tx.execute(sql`select app.set_account_blocked(${tgt}, false)`);
      return rows[0]?.n;
    });

    expect(blocked).toBe(1);
  });

  test('rollenregister/AC-5: planner with mfa: the three account functions give FORBIDDEN (42501), app.accounts and app.audit_log stay empty', async () => {
    const actor = { userId: pl, sessionStrength: 'mfa' } as const;
    const attempts = [
      sql`select app.assign_role(${tgt}, 'user')`,
      sql`select app.set_account_blocked(${tgt}, true)`,
      sql`select app.set_account_deactivated(${tgt}, true)`,
    ].map((statement) => withApiUser(actor, async (tx) => tx.execute(statement)));

    const results = await Promise.allSettled(attempts);

    expect(results.map(reasonOf)).toMatchObject([{ code: 'FORBIDDEN' }, { code: 'FORBIDDEN' }, { code: 'FORBIDDEN' }]);
    const counts = await withApiUser(actor, async (tx) => {
      const accounts = await tx.execute<{ n: number }>(sql`select count(*)::integer as n from app.accounts`);
      const audit = await tx.execute<{ n: number }>(sql`select count(*)::integer as n from app.audit_log`);
      return [accounts.rows[0]?.n, audit.rows[0]?.n];
    });
    expect(counts).toStrictEqual([0, 0]);
  });

  test('rollenregister/AC-5: the target account is not blocked or deactivated after the refused functions', async () => {
    const { rows } = await migrator.query<{ untouched: boolean }>(
      'select blocked_at is null and deactivated_at is null as untouched from better_auth."user" where id = $1',
      [tgt],
    );

    expect(rows[0]?.untouched).toBe(true);
  });
});
