import { useState } from 'react';
import { ShellFrame, type ShellProps } from './shell-frame.tsx';
import { shellMenuButton, shellMenuSheet } from './shell-menu.tsx';
import { Sidebar } from './sidebar.tsx';
import { Topbar } from './topbar.tsx';

// Shell with a sidebar (spec schillen): sidebar on the left (from md, width --shell-sidebar-width), top bar with
// profile menu, content. On narrow screens the menu button opens the same navigation in a sheet. Breakpoints in CSS, no
// matchMedia (framework §7). Skip link, focus, offline notice and printing come from ShellFrame; toasts from
// ToastProvider. Without nav items no nav, menu button or sheet; the column stays, so the layout matches the one with
// items.
/** @purpose App layout with the navigation in a column on the left and the content beside it. Also: page layout, shell, sidebar. */
export function SidebarShell({ nav, userName, menuItems, topbarActions, routeKey, buildInfo, children }: ShellProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const hasNav = nav.length > 0;
  const openMenu = () => {
    setMenuOpen(true);
  };
  return (
    <ShellFrame
      className="md:grid md:grid-cols-shell-sidebar"
      routeKey={routeKey}
      buildInfo={buildInfo}
      aside={
        <aside className="hidden border-shell-e bg-sidebar md:block print:hidden">
          {hasNav ? <Sidebar items={nav} /> : null}
        </aside>
      }
      header={
        <Topbar
          userName={userName}
          menuItems={menuItems}
          start={hasNav ? shellMenuButton(openMenu, 'md:hidden') : undefined}
          actions={topbarActions}
        />
      }
      nav={hasNav ? shellMenuSheet({ nav, open: menuOpen, onOpenChange: setMenuOpen }) : null}
    >
      {children}
    </ShellFrame>
  );
}
