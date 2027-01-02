import { useRouter } from '@tanstack/react-router';
import { ChevronDown } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { assert } from '#core/shared/assert.ts';
import { useUiTexts } from './ui-language.tsx';
import { Button } from './button.tsx';
import { cn } from './cn.ts';
import { DropdownMenu } from './dropdown-menu.tsx';
import { navCounter } from './nav-counter.tsx';
import { MORE_ACTIVE, NavLink, useIsActiveHref } from './nav-link.tsx';
import { shellBottomMenu } from './bottom-menu.tsx';
import { ShellFrame, type ShellProps } from './shell-frame.tsx';
import { shellAppName, shellMenuButton, shellMenuSheet } from './shell-menu.tsx';
import type { NavItem } from './sidebar.tsx';
import { Topbar } from './topbar.tsx';

// The default number of items in the bar before "Meer" (spec schillen, OV-1): a fixed number, no measured width
// (R-WEB-01). More items do not fit reliably next to actions and profile menu at 1280 px; an app with many items picks
// the SidebarShell.
export const TOPBAR_INLINE_ITEMS = 5;

// The items in the bar: the first `inlineItems` as links, the rest in the menu "Meer" (same order). A long name
// is truncated with an ellipsis; the full name stays the accessible name. The active item has aria-current="page",
// also in "Meer"; the button "Meer" then looks like the current page. Hidden until the bar is at least 48rem wide
// (container query @3xl, in rem so the threshold scales with the text size); below that the menu button is shown.
function TopbarNav({
  items,
  inlineItems,
}: {
  readonly items: readonly NavItem<string>[];
  readonly inlineItems: number;
}) {
  const router = useRouter();
  const isActive = useIsActiveHref();
  const uiTexts = useUiTexts();
  const inline = items.slice(0, inlineItems);
  const more = items.slice(inlineItems);
  return (
    <nav
      aria-label={uiTexts.mainNavigation}
      className="mx-auto hidden min-w-0 items-center gap-shell-nav rounded-button p-1.5 glass @3xl:flex"
    >
      {inline.map(({ label, href, icon: Icon, counter }) => (
        <NavLink key={href} href={href} className="min-w-0 shrink">
          {Icon === undefined ? null : <Icon aria-hidden="true" />}
          <span className="max-w-32 truncate">{label}</span>
          {navCounter(counter)}
        </NavLink>
      ))}
      {more.length === 0 ? null : (
        <DropdownMenu
          align="start"
          items={more.map((item) => ({
            label: item.label,
            counter: item.counter,
            current: isActive(item.href),
            onSelect: () => {
              void router.navigate({ href: item.href });
            },
          }))}
          trigger={
            <Button
              variant="ghost"
              data-active={more.some((item) => isActive(item.href)) ? 'true' : undefined}
              // The size and weight of the items beside it.
              className={cn('shrink-0 px-4 text-sm font-medium', MORE_ACTIVE)}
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

// The page scrolls a focused element clear of the bar (WCAG 2.4.11): its real height, plus the fade below it, as the
// scroll padding of the document (styles/index.css applies it only where the bar keeps its place).
function useScrollRoomForBar() {
  const bar = useRef<HTMLElement>(null);
  useEffect(() => {
    const header = bar.current;
    // jsdom has no ResizeObserver and the web tests have no kit setup file that could stub it: without this guard an
    // app's own test that renders this shell breaks after an update.
    if (header === null || typeof ResizeObserver === 'undefined') return;
    const root = document.documentElement;
    const observer = new ResizeObserver(() => {
      root.style.setProperty('--shell-scroll-top', `calc(${String(header.offsetHeight)}px + 1.5rem)`);
    });
    observer.observe(header);
    return () => {
      observer.disconnect();
      root.style.removeProperty('--shell-scroll-top');
    };
  }, []);
  return bar;
}

// Left in the bar: below a bar width of 48rem the menu button with the name of the app, from there the tile, the name and
// the items. A container, so the threshold follows the room the bar really has.
interface BarStartProps {
  readonly nav: readonly NavItem<string>[];
  readonly appName: string | undefined;
  readonly homeHref: string;
  readonly inlineItems: number;
}

function barStart(props: BarStartProps, onOpen: () => void): ReactNode {
  const { nav, appName, homeHref, inlineItems } = props;
  const hasNav = nav.length > 0;
  if (!hasNav && appName === undefined) return undefined;
  return (
    // A container has no width of its own content: the least room of the menu button and the name is set here.
    <div className={cn('@container flex flex-1 items-center gap-3', hasNav && appName ? 'min-w-25' : 'min-w-control')}>
      {hasNav ? shellMenuButton(onOpen, 'shrink-0 @3xl:hidden') : null}
      {/* The name gives way before the labels of the items; where it would cut them anyway, the tile stands alone. */}
      {shellAppName(appName, {
        href: homeHref,
        whole: 'shrink-100',
        tile: 'hidden @3xl:flex',
        text: 'max-w-48 @3xl:@max-4xl:sr-only',
      })}
      {hasNav ? <TopbarNav items={nav} inlineItems={inlineItems} /> : null}
    </div>
  );
}

// The bar stays in view from md in a window at least 40rem high. Behind it the page colour is opaque and fades below it,
// so text never runs between the items; actions and profile menu stand together on one pill of the same surface, which
// leaves the background of each button as the app chose it.
const BAR_LOOK = {
  header:
    'relative z-sticky gap-3 bg-background p-3 md:tall:sticky md:tall:top-0 md:tall:after:pointer-events-none ' +
    'md:tall:after:absolute md:tall:after:inset-x-0 md:tall:after:top-full md:tall:after:h-6 ' +
    'md:tall:after:bg-linear-to-b md:tall:after:from-background md:tall:after:to-transparent',
  end: 'gap-1 rounded-button p-1.5 glass',
};

// Shell with a top bar (spec schillen): no sidebar; from a bar width of 48rem the items sit horizontally in the bar, on
// their own surface in the middle, topbarActions and the profile menu on the right. Narrower (also below md and at 200 %
// text) the bar shows the menu button with the same sheet as the SidebarShell. From md the bar stays in view in a window
// at least 40rem high. Guarantees from ShellFrame; toasts from ToastProvider. Without nav items no nav, menu button or
// sheet.
/** @purpose App layout with the navigation in a horizontal bar above the content. Also: page layout, shell, header menu. */
export function TopbarShell(props: ShellProps & { readonly inlineItems?: number }) {
  const { nav, appName, homeHref = '/', userName, menuItems, topbarActions, routeKey, buildInfo, children } = props;
  const { inlineItems = TOPBAR_INLINE_ITEMS } = props;
  assert(Number.isInteger(inlineItems) && inlineItems >= 0, 'TopbarShell needs inlineItems: a whole number, 0 or more');
  const [menuOpen, setMenuOpen] = useState(false);
  const bar = useScrollRoomForBar();
  const uiTexts = useUiTexts();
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
          ref={bar}
          look={BAR_LOOK}
          userName={userName}
          menuItems={menuItems}
          start={barStart({ nav, appName, homeHref, inlineItems }, openMenu)}
          actions={topbarActions}
        />
      }
      nav={
        nav.length > 0 ? (
          <>
            {shellMenuSheet({
              nav,
              appLink: shellAppName(appName, { href: homeHref }),
              open: menuOpen,
              onOpenChange: setMenuOpen,
            })}
            {shellBottomMenu({ nav, label: uiTexts.mainMenu })}
          </>
        ) : null
      }
    >
      {children}
    </ShellFrame>
  );
}
