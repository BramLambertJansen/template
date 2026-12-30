import type { LucideIcon } from 'lucide-react';
import type { CanActor } from '../../shared/can.ts';
import { NavLink } from './nav-link.tsx';
import { useUiTexts } from './ui-language.tsx';

// Navigation per role (ADR 0040): the app registers items with a permission; the sidebar shows only what can() allows.
// Hiding is convenience, not security: the guard of the route and the API remain the check.
export interface NavItem<Permission extends string> {
  readonly label: string;
  readonly href: string;
  readonly permission: Permission;
  readonly icon?: LucideIcon;
}

export function visibleNavItems<Permission extends string>(
  items: readonly NavItem<Permission>[],
  actor: CanActor | null,
  can: (actor: CanActor | null, permission: Permission) => boolean,
): NavItem<Permission>[] {
  return items.filter((item) => can(actor, item.permission));
}

/** @purpose Lists the main menu links of the app in a column. Also: navigation, side menu, nav, drawer. */
export function Sidebar({ items }: { readonly items: readonly NavItem<string>[] }) {
  const uiTexts = useUiTexts();
  return (
    <nav aria-label={uiTexts.mainMenu} className="flex flex-col gap-shell-nav p-3 print:hidden">
      {items.map(({ label, href, icon: Icon }) => (
        <NavLink key={href} href={href}>
          {Icon === undefined ? null : <Icon aria-hidden="true" />}
          {label}
        </NavLink>
      ))}
    </nav>
  );
}
