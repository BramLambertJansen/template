import { describe, expect, test } from 'vitest';
import { joinExpected, kitExpected } from './permissions.test-helper.ts';
import { kitPermissions } from './permissions.ts';
import { baseRoles } from './roles.ts';

describe('the kit part of the permission table', () => {
  test('kit-app-parts/AC-7: kitPermissions with app.use has exactly the keys and roles of kitExpected', () => {
    const table = Object.fromEntries(Object.entries(kitPermissions).map(([name, rule]) => [name, [...rule.roles]]));

    expect({ 'app.use': [...baseRoles.names], ...table }).toStrictEqual(kitExpected);
  });
});

describe('joinExpected', () => {
  const kit = { 'app.use': ['user', 'admin'], 'design-system:read': ['admin'] };
  const own = { 'notes:read': ['user'] };

  test('kit-app-parts/AC-8: adds own roles to a kit row', () => {
    const ownRoles = { 'app.use': ['planner', 'auditor'], 'design-system:read': ['auditor'] };

    expect(joinExpected(kit, own, ownRoles)).toStrictEqual({
      'app.use': ['user', 'admin', 'planner', 'auditor'],
      'design-system:read': ['admin', 'auditor'],
      'notes:read': ['user'],
    });
    expect(kit['design-system:read']).toStrictEqual(['admin']);
  });

  test('kit-app-parts/AC-8: throws for an own row with the name of a kit permission', () => {
    expect(() => joinExpected(kit, { ...own, 'design-system:read': ['user'] }, {})).toThrow('design-system:read');
  });

  test('kit-app-parts/AC-8: throws for own roles on a permission outside the kit, also an own one', () => {
    expect(() => joinExpected(kit, own, { 'notes:read': ['planner'] })).toThrow('notes:read');
  });
});
