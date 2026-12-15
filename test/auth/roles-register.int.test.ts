import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { authGateway } from '../../src/core/api/auth/index.ts';
import { createDevLogin, devAuthSteps } from '../../src/core/api/dev/login-as.ts';
import { ensureAccount } from '../../src/core/api/dev/ensure-account.ts';
import { SEED_ADMIN_TOTP_SLEUTEL, SEED_DEMO_WACHTWOORD } from '../../src/core/api/dev/seed-accounts.ts';
import { createApp } from '../../src/core/api/http/create-app.ts';
import { defineRoles } from '../../src/core/shared/roles.ts';
import { roles } from '../../src/shared/roles.ts';
import { APP_ORIGIN, Browser, createTestApp } from './harness.ts';
import { addAccount, cleanupTestRoles, migratorPool, registerTestRoles, uniqueId } from './role-register-harness.ts';

// The register of the app against the database (spec rollenregister, ST-16): AC-13 (the register in the code and the rows in
// app.roles do not drift apart), AC-12 (the FK) and AC-15 (seed and dev-login with a role of the app). Real database and Better
// Auth (`pnpm test:db`). The test roles planner, eigenaar and toezicht are committed and cleaned up in beforeAll and afterAll.
const migrator = migratorPool();
const { auth, pool } = createTestApp();
const testRoles = defineRoles({ planner: { beheer: false }, eigenaar: { beheer: true }, toezicht: { beheer: true } });

beforeAll(async () => {
  await cleanupTestRoles(migrator);
});
afterAll(async () => {
  try {
    await cleanupTestRoles(migrator);
  } finally {
    await Promise.all([migrator.end(), pool.end(), auth.closePool()]);
  }
});

interface RoleRow {
  readonly name: string;
  readonly beheer: boolean;
}

async function rowsInDatabase(): Promise<RoleRow[]> {
  const { rows } = await migrator.query<RoleRow>('select name, beheer from app.roles');
  return rows;
}

describe('the register in the code and app.roles', () => {
  test('rollenregister/AC-13: every role in the register is in app.roles and vice versa', async () => {
    const inDatabase = (await rowsInDatabase()).map((row) => row.name).sort();
    const inRegister = [...roles.names].sort();

    expect({
      alleenInRegister: inRegister.filter((name) => !inDatabase.includes(name)),
      alleenInRijen: inDatabase.filter((name) => !inRegister.includes(name)),
    }).toStrictEqual({ alleenInRegister: [], alleenInRijen: [] });
  });

  test('rollenregister/AC-13: the admin flag of every role is the same in the register and in app.roles', async () => {
    const rows = await rowsInDatabase();
    const differing = rows.filter((row) => roles.names.includes(row.name) && roles.isBeheer(row.name) !== row.beheer);

    expect(differing.map((row) => row.name)).toStrictEqual([]);
  });

  test('rollenregister/AC-13: user and admin are the base rows with the fixed flags', async () => {
    const rows = (await rowsInDatabase()).filter((row) => row.name === 'user' || row.name === 'admin');

    expect(rows.map((row) => `${row.name}:${String(row.beheer)}`).sort()).toStrictEqual(['admin:true', 'user:false']);
  });
});

describe('the FK from user_roles to app.roles (AC-12)', () => {
  test('rollenregister/AC-12: assigning a role that is not in app.roles gives 23503, even as app_migrator', async () => {
    const id = uniqueId('roles-fk');
    await addAccount(migrator, id);

    await expect(migrator.query('select app.assign_role($1, $2)', [id, 'boss'])).rejects.toMatchObject({
      code: '23503',
    });
    const { rows } = await migrator.query('select 1 from public.user_roles where user_id = $1', [id]);
    expect(rows).toHaveLength(0);
  });

  test('rollenregister/AC-12: removing a role with holders gives 23503 and the holder keeps their role', async () => {
    await registerTestRoles(migrator);
    try {
      const id = uniqueId('roles-fk-carrier');
      await addAccount(migrator, id, { role: 'planner' });

      await expect(migrator.query("select app.unregister_role('planner')")).rejects.toMatchObject({ code: '23503' });
      const { rows } = await migrator.query<{ role: string }>('select role from public.user_roles where user_id = $1', [
        id,
      ]);
      expect(rows[0]?.role).toBe('planner');
    } finally {
      await cleanupTestRoles(migrator);
    }
  });
});

// The dev-login of an app with its own roles. The seed accounts here belong to the test; user and admin exist in every app.
const seedAccounts = {
  user: { email: 'gebruiker@template.test', name: 'Local User' },
  admin: { email: 'admin@template.test', name: 'Local Admin' },
  planner: { email: 'planner-roles@template.test', name: 'Planner Roles' },
  eigenaar: { email: 'eigenaar-roles@template.test', name: 'Eigenaar Roles' },
  toezicht: { email: 'toezicht-roles@template.test', name: 'Toezicht Roles' },
};
const gateway = authGateway(auth);
const devApp = createApp({
  appOrigin: APP_ORIGIN,
  roles: testRoles,
  auth: gateway,
  devLogin: createDevLogin(devAuthSteps(auth), { roles: testRoles, seedAccounts }),
});

describe('seed and dev-login with a role of the app (AC-15)', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('rollenregister/AC-15: a role in the register without a row in app.roles fails in the seed (23503) and the dev-login gives 500 INTERNAL_ERROR', async () => {
    // Like the seed: create the account and then assign the role; the role is not registered yet.
    const { userId } = await ensureAccount(auth, {
      email: 'unseeded-roles@template.test',
      name: 'Unseeded',
      password: SEED_DEMO_WACHTWOORD,
    });
    await expect(migrator.query('select app.assign_role($1, $2)', [userId, 'planner'])).rejects.toMatchObject({
      code: '23503',
    });

    // So the seed account of the role does not exist: the dev-login cannot sign in with it (an address that never exists,
    // not even from an earlier run of the next test).
    const unseeded = createApp({
      appOrigin: APP_ORIGIN,
      roles: testRoles,
      auth: gateway,
      devLogin: createDevLogin(devAuthSteps(auth), {
        roles: testRoles,
        seedAccounts: { ...seedAccounts, planner: { email: 'never-seeded-roles@template.test', name: 'Never' } },
      }),
    });
    const response = await new Browser(unseeded).post('/api/dev/login-as', { rol: 'planner' });

    expect([response.status, await response.json()]).toMatchObject([500, { code: 'INTERNAL_ERROR' }]);
  });

  test('rollenregister/AC-15: an unknown role is 400 VALIDATION', async () => {
    const response = await new Browser(devApp).post('/api/dev/login-as', { rol: 'boss' });

    expect([response.status, await response.json()]).toMatchObject([400, { code: 'VALIDATION' }]);
  });

  test('rollenregister/AC-15: after registering and seeding the dev-login gives an mfa session for every admin role and a password session for the rest', async () => {
    await registerTestRoles(migrator);
    try {
      for (const role of ['planner', 'eigenaar', 'toezicht'] as const) {
        const account = seedAccounts[role];
        const { userId } = await ensureAccount(auth, {
          email: account.email,
          name: account.name,
          password: SEED_DEMO_WACHTWOORD,
          ...(testRoles.isBeheer(role) ? { totpSecret: SEED_ADMIN_TOTP_SLEUTEL } : {}),
        });
        await migrator.query('select app.assign_role($1, $2)', [userId, role]);
      }
      const seen: string[] = [];

      for (const role of ['planner', 'eigenaar', 'toezicht'] as const) {
        const browser = new Browser(devApp);
        const response = await browser.post('/api/dev/login-as', { rol: role });
        const cookie = [...browser.cookies].map(([name, value]) => `${name}=${value}`).join('; ');
        const { session } = await gateway.getSession(new Headers({ cookie }));
        seen.push(`${String(response.status)} ${role} ${session?.sessionStrength ?? '-'}`);
      }

      expect(seen).toStrictEqual(['204 planner password', '204 eigenaar mfa', '204 toezicht mfa']);
    } finally {
      await cleanupTestRoles(migrator);
    }
  });
});
