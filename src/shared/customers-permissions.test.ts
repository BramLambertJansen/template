import { describe, expect, test } from 'vitest';
import type { CanActor } from '#core/shared/can.ts';
import { check, permissions } from './permissions.ts';
import { roles } from './roles.ts';

// Spec customers (customers/AC-1): customers:read and customers:write are granted to exactly user and admin (the admin
// with MFA, like every admin role); every other role in the registry is refused. A separate file next to the table test
// src/shared/permissions.test.ts, which gets the two names as well.
const CUSTOMER_PERMISSIONS = ['customers:read', 'customers:write'] as const;
const ALLOWED = ['user', 'admin'];

const entries = CUSTOMER_PERMISSIONS.flatMap((permission) =>
  roles.names.flatMap((role) =>
    (['password', 'mfa'] as const).map((sessionStrength) => ({
      permission,
      role,
      sessionStrength,
      allowed: ALLOWED.includes(role),
    })),
  ),
);

describe('customer permissions (customers/AC-1)', () => {
  test.each(CUSTOMER_PERMISSIONS)('customers/AC-1: %s exists in the permission table', (permission) => {
    expect([...permissions.names]).toContain(permission);
  });

  test.each(entries)(
    'customers/AC-1: $permission for $role ($sessionStrength) is decided by the table',
    ({ permission, role, sessionStrength, allowed }) => {
      const name = permissions.names.find((candidate) => candidate === permission);
      expect(name, `unknown permission ${permission}`).toBeDefined();
      if (name === undefined) return;
      const actor: CanActor = { role, sessionStrength };

      const expectedDecision = !allowed
        ? { ok: false, code: 'FORBIDDEN' }
        : role === 'admin' && sessionStrength !== 'mfa'
          ? { ok: false, code: 'MFA_REQUIRED' }
          : { ok: true };
      expect(check(actor, name)).toStrictEqual(expectedDecision);
    },
  );

  test.each(CUSTOMER_PERMISSIONS)(
    'customers/AC-1: %s: anonymous UNAUTHENTICATED, admin without MFA MFA_REQUIRED, user and admin with MFA ok',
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

  test('customers/AC-1: every role of the registry outside user and admin is refused with FORBIDDEN, if there is one', () => {
    const others = roles.names.filter((role) => !ALLOWED.includes(role));
    for (const role of others) {
      for (const permission of CUSTOMER_PERMISSIONS) {
        const name = permissions.names.find((candidate) => candidate === permission);
        if (name === undefined) throw new Error(`unknown permission ${permission}`);
        expect(check({ role, sessionStrength: 'mfa' }, name)).toStrictEqual({ ok: false, code: 'FORBIDDEN' });
      }
    }
  });
});
