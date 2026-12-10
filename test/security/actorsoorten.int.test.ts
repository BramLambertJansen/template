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
const TESTROLLEN = [PLANNER, BEHEER];

interface Bron {
  readonly register: Roles;
  readonly oracle: Readonly<Record<string, readonly string[]>>;
  readonly mfaRollen: readonly string[];
}
interface Actor {
  readonly soort: string;
  readonly userId: string;
  readonly email: string;
}
interface Sessie {
  readonly session_strength: string;
}
interface Fixtures {
  readonly actor: (soort: string, categorie: string) => Promise<Actor>;
  readonly stuurAls: (soort: string, route: AppRoute, verzoek: { readonly sample: RouteSample }) => Promise<unknown>;
  readonly A: (rol?: string) => Promise<Actor>;
  readonly B: (rol?: string) => Promise<Actor>;
  readonly sessionsOf: (userId: string) => Promise<Sessie[]>;
  readonly close: () => Promise<unknown>;
}

const fixturesModule = z.object({
  createSecurityFixtures: z.custom<(bron: Bron) => Fixtures>((waarde) => typeof waarde === 'function'),
});

const migrator = migratorPool();
const bron: Bron = {
  register: defineRoles({ [PLANNER]: { beheer: false }, [BEHEER]: { beheer: true } }),
  oracle: { 'app.use': ['user', 'admin', PLANNER, BEHEER] },
  mfaRollen: ['admin', BEHEER],
};
let t: Fixtures;
let sluitFixtures: Fixtures['close'] | undefined;

beforeAll(async () => {
  await cleanupTestRoles(migrator, TESTROLLEN);
  await migrator.query('select app.register_role($1, false)', [PLANNER]);
  await migrator.query('select app.register_role($1, true)', [BEHEER]);
  const gelezen = fixturesModule.safeParse(await import('./fixtures.ts'));
  expect(gelezen.success, 'test/security/fixtures.ts exports createSecurityFixtures').toBe(true);
  if (!gelezen.success) throw new Error('test/security/fixtures.ts does not export createSecurityFixtures');
  t = gelezen.data.createSecurityFixtures(bron);
  sluitFixtures = t.close;
}, LANG);

afterAll(async () => {
  try {
    await cleanupTestRoles(migrator, TESTROLLEN);
  } finally {
    await Promise.all([sluitFixtures?.(), migrator.end()]);
  }
}, LANG);

async function rolenVan(userId: string): Promise<string[]> {
  const { rows } = await migrator.query<{ role: string }>('select role from public.user_roles where user_id = $1', [
    userId,
  ]);
  return rows.map((rij) => rij.role);
}

async function sterktes(userId: string): Promise<string[]> {
  return (await t.sessionsOf(userId)).map((sessie) => sessie.session_strength);
}

describe('suitecontract/AC-17: a real third role from the registry', { timeout: LANG }, () => {
  test('suitecontract/AC-17: actor(suitetest_planner) has an account with role suitetest_planner and a password session', async () => {
    const planner = await t.actor(PLANNER, 'lezen');

    expect(planner.soort).toBe(PLANNER);
    expect(await rolenVan(planner.userId)).toStrictEqual([PLANNER]);
    const sterkte = await sterktes(planner.userId);
    expect(sterkte.length).toBeGreaterThan(0);
    expect(
      sterkte.every((waarde) => waarde === 'password'),
      `sessions: ${sterkte.join(', ')}`,
    ).toBe(true);
  });

  test('suitecontract/AC-17: A(suitetest_beheer) and B(suitetest_beheer) are two different accounts with role suitetest_beheer and an mfa session', async () => {
    const a = await t.A(BEHEER);
    const b = await t.B(BEHEER);

    expect(a.userId).not.toBe(b.userId);
    for (const actor of [a, b]) {
      expect(await rolenVan(actor.userId), actor.soort).toStrictEqual([BEHEER]);
      expect(await sterktes(actor.userId), actor.soort).toContain('mfa');
    }
    expect(a.soort).toBe(`${BEHEER}Mfa`);
    expect((await t.A(BEHEER)).userId, 'A stays the same account').toBe(a.userId);
    expect((await t.B(BEHEER)).userId, 'B stays the same account').toBe(b.userId);
  });

  test('suitecontract/AC-17: A(suitetest_planner) is a plain password actor with role suitetest_planner, not the user kind', async () => {
    const a = await t.A(PLANNER);

    expect(await rolenVan(a.userId)).toStrictEqual([PLANNER]);
    expect(await sterktes(a.userId)).not.toContain('mfa');
  });

  test('suitecontract/AC-17: actor(suitetest_beheerZonderMfa) has role suitetest_beheer and only a password session', async () => {
    const zonderMfa = await t.actor(`${BEHEER}ZonderMfa`, 'lezen');

    expect(await rolenVan(zonderMfa.userId)).toStrictEqual([BEHEER]);
    const sterkte = await sterktes(zonderMfa.userId);
    expect(sterkte.length).toBeGreaterThan(0);
    expect(
      sterkte.every((waarde) => waarde === 'password'),
      `sessions: ${sterkte.join(', ')}`,
    ).toBe(true);
  });

  test('suitecontract/AC-17: A(boss) and B(boss), a role outside the registry, throw with the role name', async () => {
    await expect((async () => t.A('boss'))()).rejects.toThrow('boss');
    await expect((async () => t.B('boss'))()).rejects.toThrow('boss');
  });

  test('suitecontract/AC-17: a kind outside actorSoorten (bossMfa) throws in actor and stuurAls with the message from design 7', async () => {
    const melding = "unknown actor kind 'bossMfa' (not in actorSoorten of the role registry)";
    const route = routes.at(0);
    expect(route, 'the route registry has a route').toBeDefined();
    if (route === undefined) throw new Error('the route registry is empty');

    await expect((async () => t.actor('bossMfa', 'lezen'))()).rejects.toThrow(melding);
    await expect((async () => t.stuurAls('bossMfa', route, { sample: { params: {}, invoer: {} } }))()).rejects.toThrow(
      melding,
    );
  });

  test('suitecontract/AC-17: after cleanupTestRoles the test roles are no longer in app.roles and no account still has them', async () => {
    const planner = await t.actor(PLANNER, 'lezen');
    expect(await rolenVan(planner.userId)).toStrictEqual([PLANNER]);

    try {
      const { rows: voor } = await migrator.query<{ name: string }>('select name from app.roles where name = any($1)', [
        TESTROLLEN,
      ]);
      expect(voor.map((rij) => rij.name).sort()).toStrictEqual([BEHEER, PLANNER]);
    } finally {
      await cleanupTestRoles(migrator, TESTROLLEN);
    }

    const { rows: na } = await migrator.query<{ name: string }>('select name from app.roles where name = any($1)', [
      TESTROLLEN,
    ]);
    expect(na).toStrictEqual([]);
    const { rows: dragers } = await migrator.query<{ user_id: string }>(
      'select user_id from public.user_roles where role = any($1)',
      [TESTROLLEN],
    );
    expect(dragers).toStrictEqual([]);
  });
});
