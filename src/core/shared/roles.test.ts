import { describe, expect, test } from 'vitest';
import { ROLE_NAME_MAX_LENGTH } from './limits.ts';
import { defineRoles } from './roles.ts';
import { unsafeCast } from './unsafe-cast.ts';

// Spec rollenregister (ST-16): the role registry. Core adds `user` and `admin` (beheer), the app supplies the rest.
// Without a database; the database guards the registry in db/tests/roles.sql and test/auth/roles-register.int.test.ts.
type Extra = Parameters<typeof defineRoles>[0];

const roles = defineRoles({ planner: { beheer: false }, eigenaar: { beheer: true } });

function withExtra(name: string, beheer: boolean): Extra {
  return unsafeCast<Extra>({ [name]: { beheer } }, 'test: a role that the type itself would already refuse');
}

describe('defineRoles: the registry', () => {
  test('rollenregister/AC-14: user and admin are always in it, next to the roles of the app', () => {
    expect([...roles.names].sort()).toStrictEqual(['admin', 'eigenaar', 'planner', 'user']);
    expect([...defineRoles({}).names].sort()).toStrictEqual(['admin', 'user']);
  });

  test('rollenregister/AC-14: admin is beheer and user is not; the app chooses it for its own roles', () => {
    expect(roles.names.filter((name) => roles.isBeheer(name)).sort()).toStrictEqual(['admin', 'eigenaar']);
  });

  test('rollenregister/AC-14: user or admin as an extra role throws, with either beheer flag', () => {
    for (const name of ['user', 'admin']) {
      expect(() => defineRoles(withExtra(name, true))).toThrow();
      expect(() => defineRoles(withExtra(name, false))).toThrow();
    }
  });

  test('rollenregister/AC-14: a name outside ^[a-z][a-z0-9_]*$ throws', () => {
    expect(defineRoles(withExtra('a_1', false)).names).toContain('a_1');
    for (const name of ['Baas', '1baas', 'baas-2', 'baas 2', 'baas.2', '_baas', '', 'bàas', 'baas\n']) {
      expect(() => defineRoles(withExtra(name, false)), JSON.stringify(name)).toThrow();
    }
  });

  test('rollenregister/AC-14: exactly ROLE_NAME_MAX_LENGTH characters is allowed, one more throws', () => {
    const atLimit = 'a'.repeat(ROLE_NAME_MAX_LENGTH);
    const overLimit = 'a'.repeat(ROLE_NAME_MAX_LENGTH + 1);

    expect(defineRoles(withExtra(atLimit, false)).names).toContain(atLimit);
    expect(() => defineRoles(withExtra(overLimit, false))).toThrow();
  });

  test('rollenregister/AC-14: ROLE_NAME_MAX_LENGTH is 32 (R-CODE-07)', () => {
    expect(ROLE_NAME_MAX_LENGTH).toBe(32);
  });

  // No global registration or singleton (R-LAYER-02): two registries do not affect each other. The migration text and
  // ROLE_NAME_MAX_LENGTH are kept equal by test/auth/role-name-limit.test.ts (it reads files, so in a Node project).
  test('rollenregister/AC-14: two registries are independent of each other (no global registration, R-LAYER-02)', () => {
    const first = defineRoles({ planner: { beheer: true } });
    const second = defineRoles({ planner: { beheer: false } });

    expect([first.isBeheer('planner'), second.isBeheer('planner')]).toStrictEqual([true, false]);
    expect(defineRoles({}).names).not.toContain('planner');
  });
});

describe('the registry knows no unknown role', () => {
  const unknown = [
    'baas',
    '',
    'Admin',
    'constructor',
    'toString',
    '__proto__',
    'hasOwnProperty',
    null,
    undefined,
    1,
    {},
  ];

  test('rollenregister/AC-6: an unknown name is not an admin', () => {
    expect(roles.isBeheer('eigenaar')).toBe(true);
    expect(unknown.filter((value) => roles.isBeheer(value))).toStrictEqual([]);
  });

  test('rollenregister/AC-6: parse gives null for an unknown name', () => {
    expect(roles.parse('planner')).toBe('planner');
    expect(unknown.filter((value) => roles.parse(value) !== null)).toStrictEqual([]);
  });

  test('rollenregister/AC-6: parse returns every known role unchanged', () => {
    expect(roles.names.map((name) => roles.parse(name))).toStrictEqual([...roles.names]);
  });
});
