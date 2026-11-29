import { describe, expect, test } from 'vitest';
import type { CanActor } from '#core/shared/can.ts';
import { check, permissions } from './permissions.ts';
import { roles } from './roles.ts';

// Per permissie de toegestane rollen, letterlijk (spec accountbeheer). Een nieuwe permissie laat de eerste test falen tot
// hij hier staat; daarmee krijgt elke permissie automatisch een test per verboden rol en voor een admin zonder MFA.
const expected: Record<string, readonly string[]> = {
  'app.use': ['user', 'admin'],
  'me:read': ['user', 'admin'],
  'me:update': ['user', 'admin'],
  'accounts:read': ['admin'],
  'accounts:invite': ['admin'],
  'accounts:manage': ['admin'],
  'design-system:read': ['admin'],
  // Spec bestandsopslag (deel B): de eigen bestanden; user en admin (de admin met MFA, zoals elke beheerrol).
  'files:read': ['user', 'admin'],
  'files:write': ['user', 'admin'],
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

describe('permissietabel (src/shared/permissions.ts)', () => {
  test('de tabel bevat precies de verwachte permissies', () => {
    expect([...permissions.names].sort()).toStrictEqual(Object.keys(expected).sort());
  });

  test.each(entries)('$permission voor $role ($sessionStrength)', ({ permission, role, sessionStrength, allowed }) => {
    const actor: CanActor = { role, sessionStrength };
    const name = permissions.names.find((candidate) => candidate === permission);
    expect(name, `onbekende permissie ${permission}`).toBeDefined();
    if (name === undefined) return;

    const expectedDecision = !allowed
      ? { ok: false, code: 'FORBIDDEN' }
      : role === 'admin' && sessionStrength !== 'mfa'
        ? { ok: false, code: 'MFA_REQUIRED' }
        : { ok: true };
    expect(check(actor, name)).toStrictEqual(expectedDecision);
  });

  test('zonder actor is elke permissie UNAUTHENTICATED', () => {
    for (const name of permissions.names)
      expect(check(null, name)).toStrictEqual({ ok: false, code: 'UNAUTHENTICATED' });
  });
});

// Spec bestandsopslag (files/AC-18): files:read en files:write staan voor user en admin; zonder sessie UNAUTHENTICATED en een admin
// zonder MFA MFA_REQUIRED, ook voor beide bestandspermissies afzonderlijk (de rij per rol en sterkte hierboven dekt de rest).
describe('bestandspermissies (files/AC-18)', () => {
  test.each(['files:read', 'files:write'])('files/AC-18: %s bestaat in de tabel', (permission) => {
    expect([...permissions.names]).toContain(permission);
  });

  test.each(['files:read', 'files:write'])(
    'files/AC-18: %s: anoniem UNAUTHENTICATED, admin zonder MFA MFA_REQUIRED, user en admin met MFA ok',
    (permission) => {
      const name = permissions.names.find((candidate) => candidate === permission);
      expect(name, `onbekende permissie ${permission}`).toBeDefined();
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
