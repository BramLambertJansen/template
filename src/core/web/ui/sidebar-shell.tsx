import { useState, type ReactNode } from 'react';
import type { UiTexts } from '../copy/ui.ts';
import { shellBottomMenu } from './bottom-menu.tsx';
import { cn } from './cn.ts';
import { storedMenuCollapsed, storeMenuCollapsed } from './menu-collapsed.ts';
import { ShellFrame, type ShellProps } from './shell-frame.tsx';
import { shellAppName, shellCollapseButton, shellMenuButton, shellMenuSheet } from './shell-menu.tsx';
import { Sidebar, type NavItem } from './sidebar.tsx';
import { Topbar } from './topbar.tsx';
import { useUiTexts } from './ui-language.tsx';

// The bar: above the content on a narrow screen, from md the bottom of the column, with actions and profile menu in one
// row, or under each other once the column is collapsed.
const BOTTOM = 'gap-2 border-shell-b bg-background px-3 md:shrink-0 md:border-b-0 md:bg-transparent md:py-3';
const BAR_LOOK = {
  expanded: { header: BOTTOM, end: 'gap-1 md:ms-0 md:w-full md:flex-wrap md:justify-end' },
  collapsed: { header: BOTTOM, end: 'gap-1 md:ms-0 md:w-full md:flex-col md:justify-center' },
};

interface ColumnProps {
  readonly nav: readonly NavItem<string>[];
  readonly appName: string | undefined;
  readonly homeHref: string;
  readonly collapsed: boolean;
  readonly onToggle: () => void;
  readonly texts: UiTexts;
}

// The column from md: the name of the app, the items (only this list scrolls, in a window at least 40rem high) and the
// button that collapses it. The frame puts the bar with actions and profile menu below it. A plain function, so the
// shell stays the component in the catalogue.
function column({ nav, appName, homeHref, collapsed, onToggle, texts }: ColumnProps) {
  return (
    <aside className="hidden md:flex md:flex-1 md:flex-col tall:min-h-0 print:hidden">
      {appName === undefined ? null : (
        <div className={cn('flex p-3', collapsed && 'justify-center')}>
          {shellAppName(appName, { href: homeHref, text: collapsed ? 'sr-only' : undefined })}
        </div>
      )}
      {nav.length === 0 ? null : (
        <Sidebar
          items={nav}
          collapsed={collapsed}
          className="tall:min-h-0 tall:flex-1 tall:overflow-y-auto"
          below={(tip) => shellCollapseButton({ collapsed, onToggle, texts, tip })}
        />
      )}
    </aside>
  );
}

// The start of the narrow bar: the menu button with the name of the app, without its tile. The wrapper keeps the room of
// both, so the actions wrap below before anything overlaps.
function barStart(props: Pick<ColumnProps, 'nav' | 'appName' | 'homeHref'>, onOpen: () => void): ReactNode {
  const { nav, appName, homeHref } = props;
  const hasNav = nav.length > 0;
  if (!hasNav && appName === undefined) return undefined;
  return (
    <div className={cn('flex flex-1 items-center gap-3 md:hidden', hasNav && appName ? 'min-w-25' : 'min-w-control')}>
      {hasNav ? shellMenuButton(onOpen, 'shrink-0') : null}
      {shellAppName(appName, { href: homeHref, tile: 'hidden' })}
    </div>
  );
}

// Shell with a sidebar (spec schillen): from md a column on the left (width --shell-sidebar-width, collapsed
// --shell-sidebar-collapsed-width) with the name of the app, the items, and at the bottom actions and profile menu. On
// narrow screens the bar is above the content and its menu button opens the same navigation in a sheet, which is never
// collapsed. Breakpoints in CSS, no matchMedia (framework §7). Skip link, focus, offline notice and printing come from
// ShellFrame; toasts from ToastProvider. Without nav items no nav, menu button, sheet or collapse button; the column
// stays, so the layout matches the one with items.
/** @purpose App layout with the navigation in a column on the left and the content beside it. Also: page layout, shell, sidebar. */
export function SidebarShell(props: ShellProps) {
  const { nav, appName, homeHref = '/', userName, menuItems, topbarActions, routeKey, buildInfo, children } = props;
  const [menuOpen, setMenuOpen] = useState(false);
  const [stored, setStored] = useState(storedMenuCollapsed);
  const texts = useUiTexts();
  const hasNav = nav.length > 0;
  const collapsed = hasNav && stored;
  const toggle = () => {
    storeMenuCollapsed(!collapsed);
    setStored(!collapsed);
  };
  const openMenu = () => {
    setMenuOpen(true);
  };
  return (
    <ShellFrame
      className={cn(
        'md:grid motion-safe:transition-shell-columns',
        collapsed ? 'md:grid-cols-shell-sidebar-collapsed' : 'md:grid-cols-shell-sidebar',
      )}
      routeKey={routeKey}
      buildInfo={buildInfo}
      headerInColumn
      aside={column({ nav, appName, homeHref, collapsed, onToggle: toggle, texts })}
      header={
        <Topbar
          look={BAR_LOOK[collapsed ? 'collapsed' : 'expanded']}
          userName={userName}
          menuItems={menuItems}
          start={barStart({ nav, appName, homeHref }, openMenu)}
          // An app may put a wide button here: it does not fit the collapsed column.
          actions={<div className={collapsed ? 'contents md:hidden' : 'contents'}>{topbarActions}</div>}
        />
      }
      nav={
        hasNav ? (
          <>
            {shellMenuSheet({
              nav,
              appLink: shellAppName(appName, { href: homeHref }),
              open: menuOpen,
              onOpenChange: setMenuOpen,
            })}
            {shellBottomMenu({ nav, label: texts.mainNavigation })}
          </>
        ) : null
      }
    >
      {children}
    </ShellFrame>
  );
}
