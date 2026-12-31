import { useRouter } from '@tanstack/react-router';
import { ChevronDown } from 'lucide-react';
import { useState } from 'react';
import { useUiTexts } from './ui-language.tsx';
import { Button } from './button.tsx';
import { DropdownMenu } from './dropdown-menu.tsx';
import { NavLink, useIsActiveHref } from './nav-link.tsx';
import { ShellFrame, type ShellProps } from './shell-frame.tsx';
import { shellMenuButton, shellMenuSheet } from './shell-menu.tsx';
import type { NavItem } from './sidebar.tsx';
import { Topbar } from './topbar.tsx';

// The number of items in the bar before "Meer" (spec schillen, OV-1): a fixed number, no measured width (R-WEB-01).
// More items do not fit reliably next to actions and profile menu at 1280 px; an app with many items picks the
// SidebarShell.
export const TOPBAR_INLINE_ITEMS = 5;

// The items in the bar: the first TOPBAR_INLINE_ITEMS as links, the rest in the menu "Meer" (same order). A long name
// is truncated with an ellipsis; the full name stays the accessible name. The active item has aria-current="page",
// also in "Meer"; the button "Meer" then has the active style. Hidden until the bar is at least 48rem wide (container
// query @3xl, in rem so the threshold scales with the text size); below that the menu button is shown.
function TopbarNav({ items }: { readonly items: readonly NavItem<string>[] }) {
  const router = useRouter();
  const isActive = useIsActiveHref();
  const uiTexts = useUiTexts();
  const inline = items.slice(0, TOPBAR_INLINE_ITEMS);
  const more = items.slice(TOPBAR_INLINE_ITEMS);
  return (
    <nav aria-label={uiTexts.mainNavigation} className="hidden min-w-0 items-center gap-shell-nav @3xl:flex">
      {inline.map(({ label, href, icon: Icon }) => (
        <NavLink key={href} href={href} className="max-w-32 min-w-0 shrink">
          {Icon === undefined ? null : <Icon aria-hidden="true" />}
          <span className="truncate">{label}</span>
        </NavLink>
      ))}
      {more.length === 0 ? null : (
        <DropdownMenu
          align="start"
          items={more.map((item) => ({
            label: item.label,
            current: isActive(item.href),
            onSelect: () => {
              void router.navigate({ href: item.href });
            },
          }))}
          trigger={
            <Button
              variant="ghost"
              data-active={more.some((item) => isActive(item.href)) ? 'true' : undefined}
              className="shrink-0 data-[active=true]:bg-sidebar-accent data-[active=true]:text-sidebar-accent-foreground"
            >
              {uiTexts.more}
              <ChevronDown aria-hidden="true" />
            </Button>
          }
        />
      )}
    </nav>
  );
}

// Shell with a top bar (spec schillen): no sidebar; from a bar width of 48rem the items sit horizontally in the bar,
// the items on the left, topbarActions and the profile menu on the right. Narrower (also below md and at 200 % text)
// the bar shows the menu button with the same sheet as the SidebarShell. Guarantees from ShellFrame; toasts from
// ToastProvider. Without nav items no nav, menu button or sheet.
/** @purpose App layout with the navigation in a horizontal bar above the content. Also: page layout, shell, header menu. */
export function TopbarShell({ nav, userName, menuItems, topbarActions, routeKey, buildInfo, children }: ShellProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const hasNav = nav.length > 0;
  const openMenu = () => {
    setMenuOpen(true);
  };
  return (
    <ShellFrame
      className="flex flex-col"
      routeKey={routeKey}
      buildInfo={buildInfo}
      header={
        <Topbar
          userName={userName}
          menuItems={menuItems}
          start={
            hasNav ? (
              <div className="@container flex min-w-control flex-1 items-center">
                {shellMenuButton(openMenu, '@3xl:hidden')}
                <TopbarNav items={nav} />
              </div>
            ) : undefined
          }
          actions={topbarActions}
        />
      }
      nav={hasNav ? shellMenuSheet({ nav, open: menuOpen, onOpenChange: setMenuOpen }) : null}
    >
      {children}
    </ShellFrame>
  );
}
