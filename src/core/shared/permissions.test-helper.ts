import type { KitPermission } from './can.ts';

// The expected kit part of the permission table (spec kit-and-app-parts), written by hand. Never derived from
// permissions.ts: a changed kit row has to show up as a difference.
export const kitExpected: Readonly<Record<KitPermission, readonly string[]>> = {
  'app.use': ['user', 'admin'],
  'design-system:read': ['admin'],
  'me:read': ['user', 'admin'],
  'me:update': ['user', 'admin'],
  'accounts:read': ['admin'],
  'accounts:invite': ['admin'],
  'accounts:manage': ['admin'],
};

type Expected = Readonly<Record<string, readonly string[]>>;

/** The expected table of an app: its own rows, and the kit rows with the own roles that got them (`app.use` included). */
export function joinExpected(kit: Expected, own: Expected, ownRoles: Expected): Record<string, readonly string[]> {
  const twice = Object.keys(own).filter((name) => Object.hasOwn(kit, name));
  if (twice.length > 0) throw new Error(`joinExpected: own names a kit permission: ${twice.join(', ')}`);
  const outside = Object.keys(ownRoles).filter((name) => !Object.hasOwn(kit, name));
  if (outside.length > 0) {
    throw new Error(`joinExpected: ownRoles names a permission outside the kit: ${outside.join(', ')}`);
  }
  const joined = Object.entries(kit).map(([name, roles]) => [name, [...roles, ...(ownRoles[name] ?? [])]] as const);
  return { ...Object.fromEntries(joined), ...own };
}
