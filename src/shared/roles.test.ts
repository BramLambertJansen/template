import { describe, expect, test } from 'vitest';
import * as can from '#core/shared/can.ts';
import { roles } from './roles.ts';

// The app's registry (spec rollenregister, ST-16): src/shared/roles.ts. The default registry is what the template
// ships; an app adds roles with defineRoles. The database must have the same registry:
// test/auth/roles-register.int.test.ts.
describe('the registry of the app', () => {
  test('rollenregister/AC-1: the default registry has user (no management) and admin (management)', () => {
    const beheer = roles.names.filter((name) => roles.isBeheer(name));

    expect(roles.names).toContain('user');
    expect(roles.names).toContain('admin');
    expect(beheer).toContain('admin');
    expect(beheer).not.toContain('user');
  });

  test('rollenregister/AC-1: ROLES and Role are gone from core; the registry of the app is the only source', () => {
    expect(Object.keys(can)).not.toContain('ROLES');
  });

  test('rollenregister/AC-6: a role the registry does not know is not an administrator', () => {
    expect(roles.isBeheer('admin')).toBe(true);
    expect(roles.isBeheer('boss')).not.toBe(true);
  });

  test('rollenregister/AC-6: parse gives null for a role the registry does not know and the role for a known one', () => {
    expect(roles.parse('admin')).toBe('admin');
    expect(roles.parse('boss')).toBeNull();
  });
});
