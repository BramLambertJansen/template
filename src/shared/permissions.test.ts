import { describe, expect, test } from 'vitest';
import type { CanActor } from '#core/shared/can.ts';
import { check, permissions } from './permissions.ts';
import { roles } from './roles.ts';

// Per permission the allowed roles, literally (spec accountbeheer). A new permission makes the first test fail until
// it is listed here; that way every permission automatically gets a test per forbidden role and for an admin without
// MFA.
const expected: Record<string, readonly string[]> = {
  'app.use': ['user', 'admin'],
  'me:read': ['user', 'admin'],
  'me:update': ['user', 'admin'],
  'accounts:read': ['admin'],
  'accounts:invite': ['admin'],
  'accounts:manage': ['admin'],
  'design-system:read': ['admin'],
  // Spec bestandsopslag (part B): the own files; user and admin (the admin with MFA, like every admin role).
  'files:read': ['user', 'admin'],
  'files:write': ['user', 'admin'],
  // Spec customers (customers/AC-9): the own customers; user and admin (the admin with MFA), no other role.
  'customers:read': ['user', 'admin'],
  'customers:write': ['user', 'admin'],
};

const entries = Object.entries(expected).flatMap(([permission, allowed]) =>
  roles.names.flatMap((role) =>
    (['password', 'mfa'] as const).map((sessionStrength) => ({
      permission,
      role,
      sessionStrength,
      allowed: allowed.includes(role),
    })),
  ),
);

describe('permission table (src/shared/permissions.ts)', () => {
  test('the table holds exactly the expected permissions', () => {
    expect([...permissions.names].sort()).toStrictEqual(Object.keys(expected).sort());
  });

  test.each(entries)('$permission for $role ($sessionStrength)', ({ permission, role, sessionStrength, allowed }) => {
    const actor: CanActor = { role, sessionStrength };
    const name = permissions.names.find((candidate) => candidate === permission);
    expect(name, `unknown permission ${permission}`).toBeDefined();
    if (name === undefined) return;

    const expectedDecision = !allowed
      ? { ok: false, code: 'FORBIDDEN' }
      : role === 'admin' && sessionStrength !== 'mfa'
        ? { ok: false, code: 'MFA_REQUIRED' }
        : { ok: true };
    expect(check(actor, name)).toStrictEqual(expectedDecision);
  });

  test('without an actor every permission is UNAUTHENTICATED', () => {
    for (const name of permissions.names)
      expect(check(null, name)).toStrictEqual({ ok: false, code: 'UNAUTHENTICATED' });
  });
});

// Spec bestandsopslag (files/AC-18): files:read and files:write are for user and admin; without a session
// UNAUTHENTICATED and an admin without MFA MFA_REQUIRED, also for both file permissions separately (the row per role
// and strength above covers the rest).
describe('file permissions (files/AC-18)', () => {
  test.each(['files:read', 'files:write'])('files/AC-18: %s exists in the table', (permission) => {
    expect([...permissions.names]).toContain(permission);
  });

  test.each(['files:read', 'files:write'])(
    'files/AC-18: %s: anonymous UNAUTHENTICATED, admin without MFA MFA_REQUIRED, user and admin with MFA ok',
    (permission) => {
      const name = permissions.names.find((candidate) => candidate === permission);
      expect(name, `unknown permission ${permission}`).toBeDefined();
      if (name === undefined) return;

      expect(check(null, name)).toStrictEqual({ ok: false, code: 'UNAUTHENTICATED' });
      expect(check({ role: 'admin', sessionStrength: 'password' }, name)).toStrictEqual({
        ok: false,
        code: 'MFA_REQUIRED',
      });
      expect(check({ role: 'user', sessionStrength: 'password' }, name)).toStrictEqual({ ok: true });
      expect(check({ role: 'admin', sessionStrength: 'mfa' }, name)).toStrictEqual({ ok: true });
    },
  );
});

// Spec customers (customers/AC-9): exactly user and admin; a role that is not on the permission gets FORBIDDEN. The
// template registers no third role, so a role outside the table stands in for it (the per-role rows above cover a role
// that an app registers later).
describe('customer permissions (customers/AC-9)', () => {
  test.each(['customers:read', 'customers:write'])(
    'customers/AC-9: %s holds exactly user and admin, another role FORBIDDEN',
    (permission) => {
      const name = permissions.names.find((candidate) => candidate === permission);
      expect(name, `unknown permission ${permission}`).toBeDefined();
      if (name === undefined) return;

      const allowed = roles.names.filter((role) => check({ role, sessionStrength: 'mfa' }, name).ok);
      expect([...allowed].sort()).toStrictEqual(['admin', 'user']);
      expect(check({ role: 'planner', sessionStrength: 'mfa' }, name)).toStrictEqual({ ok: false, code: 'FORBIDDEN' });
      expect(check({ role: 'admin', sessionStrength: 'password' }, name)).toStrictEqual({
        ok: false,
        code: 'MFA_REQUIRED',
      });
    },
  );
});
