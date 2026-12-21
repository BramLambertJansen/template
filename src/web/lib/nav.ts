import { FileText, Home, LayoutDashboard, Users } from 'lucide-react';
import type { NavItem } from '#core/web/ui/sidebar.tsx';
import type { Permission } from '#shared/permissions.ts';
import { copy } from '#web/copy/ui.ts';

// Sidebar per role (spec accountbeheer, ADR 0040): user sees Home, admin also Dashboard;
// everyone with files:read sees Bestanden (spec bestandsopslag), everyone with customers:read sees Klanten (spec customers).
export const navItems: readonly NavItem<Permission>[] = [
  { label: copy.nav.home, href: '/', permission: 'app.use', icon: Home },
  { label: copy.nav.dashboard, href: '/admin', permission: 'accounts:read', icon: LayoutDashboard },
  { label: copy.nav.files, href: '/bestanden', permission: 'files:read', icon: FileText },
  { label: copy.nav.customers, href: '/klanten', permission: 'customers:read', icon: Users },
];
