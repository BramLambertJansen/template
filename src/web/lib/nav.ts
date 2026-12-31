import { FileText, Home, LayoutDashboard } from 'lucide-react';
import type { NavItem } from '#core/web/ui/sidebar.tsx';
import type { Permission } from '#shared/permissions.ts';
import { copy } from '#web/copy/ui.ts';

// The main menu of the app (spec schillen, part C): 'side' is a column that collapses, 'top' a bar that stays in view.
// Both take the same list below. Which one fits: docs/golden-path.md, "The main menu: on top or on the side".
export const menuPlace: 'side' | 'top' = 'top';

// How many items the top menu shows before "More": a whole number, 0 or more.
export const itemsBeforeMore = 5;

// Main menu per role (spec accountbeheer, ADR 0040): user sees Home, admin also Dashboard;
// everyone with files:read sees Bestanden (spec bestandsopslag).
export const navItems: readonly NavItem<Permission>[] = [
  { label: copy.nav.home, href: '/', permission: 'app.use', icon: Home },
  { label: copy.nav.dashboard, href: '/admin', permission: 'accounts:read', icon: LayoutDashboard },
  { label: copy.nav.files, href: '/bestanden', permission: 'files:read', icon: FileText },
];
