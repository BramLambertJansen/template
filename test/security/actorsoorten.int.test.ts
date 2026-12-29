import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { routes } from '../../src/api/app.ts';
import { defineRoles, type Roles } from '../../src/core/shared/roles.ts';
import { cleanupTestRoles, migratorPool } from '../auth/role-register-harness.ts';
import type { AppRoute, RouteSample } from './fixtures.ts';

// suitecontract/AC-17 (docs/template/specs/suite-volgt-contract.md, design 7, lesson #719): the only place with a real
// third role. `createSecurityFixtures(bron)` creates, for a role from the registry of the source, the account with that
// role in public.user_roles and the right session strength (password, or mfa for `<rol>Mfa`). Test roles
// suitetest_planner (does not count as admin) and suitetest_beheer (counts as admin) are committed via
// app.register_role and cleaned up idempotently with cleanupTestRoles (in beforeAll and in finally), so they do not
// clash with planner, eigenaar and toezicht from the other role tests. Real database, Better Auth and Mailpit
// (`pnpm test:db`).
//
// Expected interface (to be built by the developer in test/security/fixtures.ts): `createSecurityFixtures(bron?)` with
// `bron = { register: Roles, oracle: Readonly<Record<string, readonly string[]>>, mfaRollen: readonly string[] }`;
// `actor(soort: string, categorie)`, `stuurAls(soort: string, ...)`, `A(rol: string = 'user')` and `B(rol: string = 'user')`
// take every kind or role name from the registry of the source; `account()` in test/api/account-harness.ts takes every
// role name. Read dynamically here and typed with its own minimal interface, so this file compiles before they exist and
// then fails on an assertion.
const LANG = 120_000;
const PLANNER = 'suitetest_planner';
const BEHEER = 'suitetest_beheer';
const TEST_ROLES = [PLANNER, BEHEER];

interface Source {
  readonly register: Roles;
  readonly oracle: Readonly<Record<string, readonly string[]>>;
  readonly mfaRollen: readonly string[];
}
interface Actor {
  readonly kind: string;
  readonly userId: string;
  readonly email: string;
}
interface Session {
  readonly session_strength: string;
}
interface Fixtures {
  readonly actor: (kind: string, category: string) => Promise<Actor>;
  readonly sendAs: (kind: string, route: AppRoute, request: { readonly sample: RouteSample }) => Promise<unknown>;
  readonly A: (role?: string) => Promise<Actor>;
  readonly B: (role?: string) => Promise<Actor>;
  readonly sessionsOf: (userId: string) => Promise<Session[]>;
  readonly close: () => Promise<unknown>;
}

const fixturesModule = z.object({
  createSecurityFixtures: z.custom<(source: Source) => Fixtures>((value) => typeof value === 'function'),
});

const migrator = migratorPool();
const source: Source = {
  register: defineRoles({ [PLANNER]: { beheer: false }, [BEHEER]: { beheer: true } }),
  oracle: { 'app.use': ['user', 'admin', PLANNER, BEHEER] },
  mfaRollen: ['admin', BEHEER],
};
let t: Fixtures;
let closeFixtures: Fixtures['close'] | undefined;

beforeAll(async () => {
  await cleanupTestRoles(migrator, TEST_ROLES);
  await migrator.query('select app.register_role($1, false)', [PLANNER]);
  await migrator.query('select app.register_role($1, true)', [BEHEER]);
  const parsed = fixturesModule.safeParse(await import('./fixtures.ts'));
  expect(parsed.success, 'test/security/fixtures.ts exports createSecurityFixtures').toBe(true);
  if (!parsed.success) throw new Error('test/security/fixtures.ts does not export createSecurityFixtures');
  t = parsed.data.createSecurityFixtures(source);
  closeFixtures = t.close;
}, LANG);

afterAll(async () => {
  try {
    await cleanupTestRoles(migrator, TEST_ROLES);
  } finally {
    await Promise.all([closeFixtures?.(), migrator.end()]);
  }
}, LANG);

async function roleOf(userId: string): Promise<string[]> {
  const { rows } = await migrator.query<{ role: string }>('select role from public.user_roles where user_id = $1', [
    userId,
  ]);
  return rows.map((row) => row.role);
}

async function strengths(userId: string): Promise<string[]> {
  return (await t.sessionsOf(userId)).map((session) => session.session_strength);
}

describe('suitecontract/AC-17: a real third role from the registry', { timeout: LANG }, () => {
  test('suitecontract/AC-17: actor(suitetest_planner) has an account with role suitetest_planner and a password session', async () => {
    const planner = await t.actor(PLANNER, 'lezen');

    expect(planner.kind).toBe(PLANNER);
    expect(await roleOf(planner.userId)).toStrictEqual([PLANNER]);
    const strength = await strengths(planner.userId);
    expect(strength.length).toBeGreaterThan(0);
    expect(
      strength.every((value) => value === 'password'),
      `sessions: ${strength.join(', ')}`,
    ).toBe(true);
  });

  test('suitecontract/AC-17: A(suitetest_beheer) and B(suitetest_beheer) are two different accounts with role suitetest_beheer and an mfa session', async () => {
    const a = await t.A(BEHEER);
    const b = await t.B(BEHEER);

    expect(a.userId).not.toBe(b.userId);
    for (const actor of [a, b]) {
      expect(await roleOf(actor.userId), actor.kind).toStrictEqual([BEHEER]);
      expect(await strengths(actor.userId), actor.kind).toContain('mfa');
    }
    expect(a.kind).toBe(`${BEHEER}Mfa`);
    expect((await t.A(BEHEER)).userId, 'A stays the same account').toBe(a.userId);
    expect((await t.B(BEHEER)).userId, 'B stays the same account').toBe(b.userId);
  });

  test('suitecontract/AC-17: A(suitetest_planner) is a plain password actor with role suitetest_planner, not the user kind', async () => {
    const a = await t.A(PLANNER);

    expect(await roleOf(a.userId)).toStrictEqual([PLANNER]);
    expect(await strengths(a.userId)).not.toContain('mfa');
  });

  test('suitecontract/AC-17: actor(suitetest_beheerZonderMfa) has role suitetest_beheer and only a password session', async () => {
    const withoutMfa = await t.actor(`${BEHEER}ZonderMfa`, 'lezen');

    expect(await roleOf(withoutMfa.userId)).toStrictEqual([BEHEER]);
    const strength = await strengths(withoutMfa.userId);
    expect(strength.length).toBeGreaterThan(0);
    expect(
      strength.every((value) => value === 'password'),
      `sessions: ${strength.join(', ')}`,
    ).toBe(true);
  });

  test('suitecontract/AC-17: A(boss) and B(boss), a role outside the registry, throw with the role name', async () => {
    await expect((async () => t.A('boss'))()).rejects.toThrow('boss');
    await expect((async () => t.B('boss'))()).rejects.toThrow('boss');
  });

  test('suitecontract/AC-17: a kind outside actorSoorten (bossMfa) throws in actor and stuurAls with the message from design 7', async () => {
    const message = "unknown actor kind 'bossMfa' (not in actorSoorten of the role registry)";
    const route = routes.at(0);
    expect(route, 'the route registry has a route').toBeDefined();
    if (route === undefined) throw new Error('the route registry is empty');

    await expect((async () => t.actor('bossMfa', 'lezen'))()).rejects.toThrow(message);
    await expect((async () => t.sendAs('bossMfa', route, { sample: { params: {}, input: {} } }))()).rejects.toThrow(
      message,
    );
  });

  test('suitecontract/AC-17: after cleanupTestRoles the test roles are no longer in app.roles and no account still has them', async () => {
    const planner = await t.actor(PLANNER, 'lezen');
    expect(await roleOf(planner.userId)).toStrictEqual([PLANNER]);

    try {
      const { rows: before } = await migrator.query<{ name: string }>(
        'select name from app.roles where name = any($1)',
        [TEST_ROLES],
      );
      expect(before.map((row) => row.name).sort()).toStrictEqual([BEHEER, PLANNER]);
    } finally {
      await cleanupTestRoles(migrator, TEST_ROLES);
    }

    const { rows: after } = await migrator.query<{ name: string }>('select name from app.roles where name = any($1)', [
      TEST_ROLES,
    ]);
    expect(after).toStrictEqual([]);
    const { rows: dragers } = await migrator.query<{ user_id: string }>(
      'select user_id from public.user_roles where role = any($1)',
      [TEST_ROLES],
    );
    expect(dragers).toStrictEqual([]);
  });
});
