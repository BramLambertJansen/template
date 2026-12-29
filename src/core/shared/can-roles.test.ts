import { describe, expect, test } from 'vitest';
import { type CanActor, definePermissions, type SessionStrength } from './can.ts';
import { defineRoles } from './roles.ts';
import { unsafeCast } from './unsafe-cast.ts';

// Spec rollenregister (ST-16): can() with its own registry, without changing core. Test registry of the spec: planner
// (no admin), eigenaar (admin) and toezicht (admin). Test table: eigenaar has reports:read and reports:manage,
// toezicht plans:read, planner plans:read. Admin role: every allowed permission requires an MFA session (framework §6, ADR 0040).
const roles = defineRoles({ planner: { beheer: false }, eigenaar: { beheer: true }, toezicht: { beheer: true } });
const permissions = definePermissions(roles, {
  'plans:read': { roles: ['planner', 'toezicht'] },
  'reports:read': { roles: ['eigenaar'] },
  'reports:manage': { roles: ['eigenaar'] },
});

const actor = (role: (typeof roles.names)[number], sessionStrength: SessionStrength): CanActor => ({
  role,
  sessionStrength,
});
const FORBIDDEN = { ok: false, code: 'FORBIDDEN' } as const;
const MFA_REQUIRED = { ok: false, code: 'MFA_REQUIRED' } as const;
const OK = { ok: true } as const;

// Per permission the allowed roles, literally; 'app.use' belongs to every role in the registry (core, ADR 0040).
const allowed: Record<string, readonly string[]> = {
  'app.use': ['user', 'admin', 'planner', 'eigenaar', 'toezicht'],
  // The kit part of the table (spec kit-and-app-parts); no grant here, so no own role has it.
  'design-system:read': ['admin'],
  'me:read': ['user', 'admin'],
  'me:update': ['user', 'admin'],
  'accounts:read': ['admin'],
  'accounts:invite': ['admin'],
  'accounts:manage': ['admin'],
  'plans:read': ['planner', 'toezicht'],
  'reports:read': ['eigenaar'],
  'reports:manage': ['eigenaar'],
};
const BEHEER = ['admin', 'eigenaar', 'toezicht'];

describe('definePermissions(roles, table)', () => {
  test('rollenregister/AC-2: the table knows the registry and holds the permissions of core and of the app', () => {
    expect(permissions.roles).toBe(roles);
    expect([...permissions.names].sort()).toStrictEqual(Object.keys(allowed).sort());
  });

  test('rollenregister/AC-2: planner (no beheer): app.use and plans:read succeed with a password session, the rest FORBIDDEN', () => {
    expect(permissions.check(actor('planner', 'password'), 'app.use')).toStrictEqual(OK);
    expect(permissions.check(actor('planner', 'password'), 'plans:read')).toStrictEqual(OK);
    expect(permissions.check(actor('planner', 'password'), 'reports:read')).toStrictEqual(FORBIDDEN);
    expect(permissions.check(actor('planner', 'password'), 'reports:manage')).toStrictEqual(FORBIDDEN);
  });

  test.each(
    Object.entries(allowed).flatMap(([permission, roleNames]) =>
      roles.names.flatMap((role) =>
        (['password', 'mfa'] as const).map((sessionStrength) => ({
          permission,
          role,
          sessionStrength,
          expected: !roleNames.includes(role)
            ? FORBIDDEN
            : BEHEER.includes(role) && sessionStrength === 'password'
              ? MFA_REQUIRED
              : OK,
        })),
      ),
    ),
  )(
    'rollenregister/AC-2: $permission for $role ($sessionStrength): $expected.code',
    ({ permission, role, sessionStrength, expected }) => {
      const name = permissions.names.find((candidate) => candidate === permission);
      if (name === undefined) throw new Error(`unknown permission ${permission}`);

      expect(permissions.check(actor(role, sessionStrength), name)).toStrictEqual(expected);
    },
  );

  test('rollenregister/AC-3: eigenaar with a password session: every allowed permission is MFA_REQUIRED, also app.use', () => {
    const password = actor('eigenaar', 'password');

    expect(permissions.check(password, 'reports:read')).toStrictEqual(MFA_REQUIRED);
    expect(permissions.check(password, 'reports:manage')).toStrictEqual(MFA_REQUIRED);
    expect(permissions.check(password, 'app.use')).toStrictEqual(MFA_REQUIRED);
    // Not allowed stays FORBIDDEN, also for an admin role without MFA (the role comes before the session strength).
    expect(permissions.check(password, 'plans:read')).toStrictEqual(FORBIDDEN);
  });

  test('rollenregister/AC-3: eigenaar with an mfa session may use reports:read and reports:manage', () => {
    expect(permissions.check(actor('eigenaar', 'mfa'), 'reports:read')).toStrictEqual(OK);
    expect(permissions.check(actor('eigenaar', 'mfa'), 'reports:manage')).toStrictEqual(OK);
  });

  test('rollenregister/AC-6: toezicht (beheer, without reports:read): plans:read with MFA, reports:read FORBIDDEN', () => {
    expect(permissions.check(actor('toezicht', 'mfa'), 'plans:read')).toStrictEqual(OK);
    expect(permissions.check(actor('toezicht', 'password'), 'plans:read')).toStrictEqual(MFA_REQUIRED);
    expect(permissions.check(actor('toezicht', 'mfa'), 'reports:read')).toStrictEqual(FORBIDDEN);
  });

  test('rollenregister/AC-12: a role outside the registry is FORBIDDEN on every permission, also app.use', () => {
    const unknown = unsafeCast<CanActor>(
      { role: 'spook', sessionStrength: 'mfa' },
      'test: a role that exists only in the database',
    );

    expect(permissions.names.map((name) => permissions.check(unknown, name))).toStrictEqual(
      permissions.names.map(() => FORBIDDEN),
    );
  });

  test('rollenregister/AC-12: without an actor UNAUTHENTICATED still applies', () => {
    expect(permissions.check(null, 'app.use')).toStrictEqual({ ok: false, code: 'UNAUTHENTICATED' });
  });
});

// The flag `beheer` lives in the registry, not in the table: when it changes, the MFA requirement changes with it.
describe('the beheer flag decides the MFA requirement', () => {
  const table = { 'notes:read': { roles: ['eigenaar'] } } as const;
  const withBeheer = definePermissions(defineRoles({ eigenaar: { beheer: true } }), table);
  const withoutBeheer = definePermissions(defineRoles({ eigenaar: { beheer: false } }), table);

  test('rollenregister/AC-16: if a role gets beheer, allowed permissions give MFA_REQUIRED for a password session', () => {
    expect(withoutBeheer.check(actor('eigenaar', 'password'), 'notes:read')).toStrictEqual(OK);
    expect(withBeheer.check(actor('eigenaar', 'password'), 'notes:read')).toStrictEqual(MFA_REQUIRED);
    expect(withBeheer.check(actor('eigenaar', 'password'), 'app.use')).toStrictEqual(MFA_REQUIRED);
  });

  test('rollenregister/AC-16: if a role loses beheer, an mfa session keeps only the permissions of the role', () => {
    expect(withBeheer.check(actor('eigenaar', 'mfa'), 'notes:read')).toStrictEqual(OK);
    expect(withoutBeheer.check(actor('eigenaar', 'mfa'), 'notes:read')).toStrictEqual(OK);
    // An mfa session grants no extra permissions: not in the table stays FORBIDDEN, with or without admin.
    expect(
      definePermissions(defineRoles({ eigenaar: { beheer: false } }), { 'x:y': { roles: [] } }).check(
        actor('eigenaar', 'mfa'),
        'x:y',
      ),
    ).toStrictEqual(FORBIDDEN);
  });

  test('rollenregister/AC-16: admin keeps beheer and user does not have it, also in a registry without extra roles', () => {
    const base = definePermissions(defineRoles({}), { 'notes:read': { roles: ['user', 'admin'] } });

    expect(base.check({ role: 'admin', sessionStrength: 'password' }, 'notes:read')).toStrictEqual(MFA_REQUIRED);
    expect(base.check({ role: 'user', sessionStrength: 'password' }, 'notes:read')).toStrictEqual(OK);
  });

  test('rollenregister/AC-2: an app cannot redefine app.use, also not with a registry', () => {
    expect(() => definePermissions(roles, { 'app.use': { roles: ['planner'] } })).toThrow('already exists in core');
  });
});
