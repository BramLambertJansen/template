import { describe, expect, test } from 'vitest';
import { type CanActor, definePermissions, type KitPermission } from './can.ts';
import { baseRoles, defineRoles, type Roles } from './roles.ts';
import { unsafeCast } from './unsafe-cast.ts';

const permissions = definePermissions(baseRoles, {
  'notes:read': { roles: ['user', 'admin'] },
  'users:manage': { roles: ['admin'] },
});
const user: CanActor = { role: 'user', sessionStrength: 'password' };
const adminWithoutMfa: CanActor = { role: 'admin', sessionStrength: 'password' };
const admin: CanActor = { role: 'admin', sessionStrength: 'mfa' };

describe('can() (framework §6, ADR 0040)', () => {
  test('zonder actor: UNAUTHENTICATED', () => {
    expect(permissions.check(null, 'notes:read')).toStrictEqual({ ok: false, code: 'UNAUTHENTICATED' });
  });

  test('een rol zonder de permissie: FORBIDDEN', () => {
    expect(permissions.check(user, 'users:manage')).toStrictEqual({ ok: false, code: 'FORBIDDEN' });
  });

  test('een admin zonder MFA: MFA_REQUIRED, ook voor een permissie die users ook hebben', () => {
    expect(permissions.check(adminWithoutMfa, 'users:manage')).toStrictEqual({ ok: false, code: 'MFA_REQUIRED' });
    expect(permissions.check(adminWithoutMfa, 'notes:read')).toStrictEqual({ ok: false, code: 'MFA_REQUIRED' });
    expect(permissions.check(adminWithoutMfa, 'app.use')).toStrictEqual({ ok: false, code: 'MFA_REQUIRED' });
  });

  test('een user heeft geen MFA nodig; een admin met MFA mag alles van zijn rol', () => {
    expect(permissions.can(user, 'notes:read')).toBe(true);
    expect(permissions.can(admin, 'users:manage')).toBe(true);
  });

  test("core levert 'app.use' voor elke ingelogde rol", () => {
    expect(permissions.names).toContain('app.use');
    expect(permissions.can(user, 'app.use')).toBe(true);
  });

  test("een app kan 'app.use' niet herdefiniëren", () => {
    expect(() => definePermissions(baseRoles, { 'app.use': { roles: ['admin'] } })).toThrow('bestaat al in core');
  });
});

describe('kit permissions and grants (spec kit-and-app-parts)', () => {
  const roles = defineRoles({ auditor: { beheer: true }, keeper: { beheer: true }, planner: { beheer: false } });
  // Typed without names, so that a grant the types refuse still reaches the check at load.
  const anyRoles: Roles = roles;
  const own = { 'notes:read': { roles: ['user', 'admin'] } };
  const password = (role: string): CanActor => ({ role, sessionStrength: 'password' });
  const mfa = (role: string): CanActor => ({ role, sessionStrength: 'mfa' });
  const forbidden = { ok: false, code: 'FORBIDDEN' };

  test('kit-app-parts/AC-1: with an empty own table the names are app.use and the kit table, design-system:read for admin with MFA', () => {
    const kit = definePermissions(baseRoles, {});

    expect([...kit.names].sort()).toStrictEqual([
      'accounts:invite',
      'accounts:manage',
      'accounts:read',
      'app.use',
      'design-system:read',
      'me:read',
      'me:update',
    ]);
    expect(kit.check(password('user'), 'design-system:read')).toStrictEqual(forbidden);
    expect(kit.check(mfa('user'), 'design-system:read')).toStrictEqual(forbidden);
    expect(kit.check(password('admin'), 'design-system:read')).toStrictEqual({ ok: false, code: 'MFA_REQUIRED' });
    expect(kit.check(mfa('admin'), 'design-system:read')).toStrictEqual({ ok: true });
  });

  test('kit-app-parts/AC-2: an own permission with the name of a kit permission throws with that name', () => {
    expect(() => definePermissions(baseRoles, { 'design-system:read': { roles: ['user'] } })).toThrow(
      'design-system:read',
    );
  });

  test('kit-app-parts/AC-3: a grant gives an own beheer role exactly that kit permission, with MFA', () => {
    const without = definePermissions(roles, own);
    const granted = definePermissions(roles, own, { auditor: ['design-system:read'] });

    expect(granted.check(mfa('auditor'), 'design-system:read')).toStrictEqual({ ok: true });
    expect(granted.check(password('auditor'), 'design-system:read')).toStrictEqual({ ok: false, code: 'MFA_REQUIRED' });
    expect(granted.check(mfa('auditor'), 'notes:read')).toStrictEqual(forbidden);
    for (const role of ['keeper', 'planner']) {
      expect(granted.check(mfa(role), 'design-system:read')).toStrictEqual(forbidden);
    }
    expect([...granted.names].sort()).toStrictEqual([...without.names].sort());
    for (const name of granted.names) {
      for (const actor of [password('user'), mfa('user'), password('admin'), mfa('admin')]) {
        expect(granted.check(actor, name)).toStrictEqual(without.check(actor, name));
      }
    }
  });

  test.each(['user', 'admin', 'stranger'])('kit-app-parts/AC-4: a grant for %s throws with the role name', (role) => {
    // 'app.use' is fine for every role, so only the rule on the role name can refuse it.
    expect(() => definePermissions(anyRoles, own, { [role]: ['app.use'] })).toThrow(role);
  });

  test.each(['billing:export', 'notes:read'])(
    'kit-app-parts/AC-5: a grant of %s, which the kit does not have, throws with the permission name',
    (name) => {
      const permission = unsafeCast<KitPermission>(name, 'a name outside the kit, on purpose');

      expect(() => definePermissions(anyRoles, own, { auditor: [permission] })).toThrow(name);
    },
  );

  test('kit-app-parts/AC-6: design-system:read for a role without beheer throws, a grant of app.use changes nothing', () => {
    const grant = () => definePermissions(roles, own, { planner: ['design-system:read'] });

    expect(grant).toThrow('planner');
    expect(grant).toThrow('design-system:read');
    const without = definePermissions(roles, own);
    const granted = definePermissions(roles, own, { planner: ['app.use'] });
    expect([...granted.names].sort()).toStrictEqual([...without.names].sort());
    for (const name of granted.names) {
      for (const role of roles.names) {
        for (const actor of [password(role), mfa(role)]) {
          expect(granted.check(actor, name)).toStrictEqual(without.check(actor, name));
        }
      }
    }
  });
});

// Spec account-module, "Roles and who sees what": the permissions of the account list are kit rows now.
describe('account permissions in the kit table (spec account-module)', () => {
  const roles = defineRoles({ auditor: { beheer: true }, planner: { beheer: false } });
  const anyRoles: Roles = roles;
  const password = (role: string): CanActor => ({ role, sessionStrength: 'password' });
  const mfa = (role: string): CanActor => ({ role, sessionStrength: 'mfa' });
  // A name that is not a kit permission yet must reach the check, not stop the compiler.
  const kitName = (name: string) => unsafeCast<KitPermission>(name, 'a kit permission named as text');

  test.each(['me:read', 'me:update', 'accounts:read', 'accounts:invite', 'accounts:manage'])(
    'account-module/AC-15: an own permission named %s throws with that name',
    (name) => {
      expect(() => definePermissions(baseRoles, { [name]: { roles: ['user'] } })).toThrow(name);
    },
  );

  // me:read is for every role, so only the check on the role itself can refuse it.
  test.each(['user', 'admin', 'stranger'])(
    'account-module/AC-15: a grant of me:read for %s throws with the role name',
    (role) => {
      expect(() => definePermissions(anyRoles, {}, { [role]: [kitName('me:read')] })).toThrow(role);
    },
  );

  test('account-module/AC-15: a grant of an unknown account permission throws with its name', () => {
    expect(() => definePermissions(anyRoles, {}, { auditor: [kitName('accounts:erase')] })).toThrow('accounts:erase');
  });

  test.each(['accounts:read', 'accounts:invite', 'accounts:manage'])(
    'account-module/AC-15: %s goes to a role with beheer and not to a role without',
    (name) => {
      const refused = () => definePermissions(anyRoles, {}, { planner: [kitName(name)] });

      expect(refused).toThrow('planner');
      expect(refused).toThrow(name);
      const granted = definePermissions(anyRoles, {}, { auditor: [kitName(name)] });
      expect(granted.check(mfa('auditor'), kitName(name))).toStrictEqual({ ok: true });
    },
  );

  test('account-module/AC-16: a grant gives the own role exactly the named permissions; user and admin stay', () => {
    const without = definePermissions(anyRoles, {});
    const granted = definePermissions(
      anyRoles,
      {},
      { auditor: [kitName('accounts:read')], planner: [kitName('me:read'), kitName('me:update')] },
    );
    const gained = ['auditor accounts:read', 'planner me:read', 'planner me:update'];

    for (const name of ['me:read', 'me:update', 'accounts:read', 'accounts:invite', 'accounts:manage']) {
      for (const actor of roles.names.flatMap((role) => [password(role), mfa(role)])) {
        const expected = gained.includes(`${actor.role} ${name}`)
          ? actor.role === 'auditor' && actor.sessionStrength === 'password'
            ? { ok: false, code: 'MFA_REQUIRED' }
            : { ok: true }
          : without.check(actor, kitName(name));
        expect(granted.check(actor, kitName(name)), `${actor.role} ${name}`).toStrictEqual(expected);
      }
    }
    for (const kit of [without, granted]) {
      expect(kit.check(password('user'), kitName('me:read'))).toStrictEqual({ ok: true });
      expect(kit.check(password('admin'), kitName('me:read'))).toStrictEqual({ ok: false, code: 'MFA_REQUIRED' });
      for (const name of ['accounts:read', 'accounts:invite', 'accounts:manage']) {
        expect(kit.check(mfa('user'), kitName(name))).toStrictEqual({ ok: false, code: 'FORBIDDEN' });
        expect(kit.check(password('admin'), kitName(name))).toStrictEqual({ ok: false, code: 'MFA_REQUIRED' });
        expect(kit.check(mfa('admin'), kitName(name))).toStrictEqual({ ok: true });
      }
    }
  });
});
