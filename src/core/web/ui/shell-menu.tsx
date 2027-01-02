import { useRouter } from '@tanstack/react-router';
import { Menu, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from './button.tsx';
import { cn } from './cn.ts';
import { Dialog } from './dialog.tsx';
import { followInternalLink } from './internal-link.ts';
import { navTipBubble, navTipHandlers } from './nav-item.tsx';
import { Sidebar, type NavItem } from './sidebar.tsx';
import type { NavTip } from './tip.tsx';
import type { UiTexts } from '../copy/ui.ts';
import { useUiTexts } from './ui-language.tsx';

// Shared by SidebarShell and TopbarShell (spec schillen): the menu button in the bar and the sheet with all items it
// opens, and the name of the app. Plain functions, not components: the shells are the components in the catalogue. The
// private components below exist only to read the texts of the provider and the router.

function MenuButton({ onOpen, className }: { readonly onOpen: () => void; readonly className: string }) {
  const uiTexts = useUiTexts();
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={uiTexts.openMenu}
      // Where the bottom menu shows, it takes this button's place.
      className={cn(className, 'bottom-menu:hidden')}
      onClick={onOpen}
    >
      <Menu aria-hidden="true" />
    </Button>
  );
}

export function shellMenuButton(onOpen: () => void, className: string): ReactNode {
  return <MenuButton onOpen={onOpen} className={className} />;
}

interface CollapseState {
  readonly collapsed: boolean;
  readonly onToggle: () => void;
  readonly texts: Pick<UiTexts, 'collapseMenu' | 'expandMenu'>;
  // The tip of the collapsed column, as the items have.
  readonly tip: NavTip | undefined;
}

const COLLAPSE_TIP = 'collapse-menu';

// One button for both states, so the focus stays on it.
export function shellCollapseButton({ collapsed, onToggle, texts, tip }: CollapseState): ReactNode {
  const Icon = collapsed ? PanelLeftOpen : PanelLeftClose;
  const label = collapsed ? texts.expandMenu : texts.collapseMenu;
  return (
    <div className="px-3 pt-1">
      <Button
        variant="ghost"
        // Collapsed it does not shrink on a press: a scaled button would move the fixed tip inside it.
        className={cn(
          'w-full [&_svg]:size-5',
          collapsed ? 'px-0 motion-safe:active:scale-none' : 'justify-start gap-3 px-4',
        )}
        aria-expanded={!collapsed}
        {...(tip === undefined ? {} : navTipHandlers(tip, COLLAPSE_TIP))}
        onClick={() => {
          // A tip of the collapsed column does not come back with the next collapse.
          tip?.leave('hover');
          tip?.leave('focus');
          onToggle();
        }}
      >
        <Icon aria-hidden="true" />
        <span className={collapsed ? 'sr-only' : undefined}>{label}</span>
        {tip === undefined ? null : navTipBubble(tip, COLLAPSE_TIP, label)}
      </Button>
    </div>
  );
}

interface AppNameParts {
  // Where the name leads: the start screen of the app.
  readonly href: string;
  // Classes of the whole, of the tile with the first letter, and of the name beside it.
  readonly whole?: string;
  readonly tile?: string;
  readonly text?: string | undefined;
}

function AppName({ name, href, whole, tile, text }: AppNameParts & { readonly name: string }) {
  const router = useRouter();
  const uiTexts = useUiTexts();
  return (
    <a
      data-app-name=""
      href={href}
      onClick={(event) => {
        followInternalLink(event, undefined, () => void router.navigate({ href }));
      }}
      className={cn(
        'relative flex min-h-control min-w-control items-center gap-3 rounded-control focus-visible:outline-none ' +
          'focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
        whole,
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'flex size-control shrink-0 items-center justify-center rounded-control bg-primary font-semibold text-primary-foreground',
          tile,
        )}
      >
        {Array.from(name)[0]}
      </span>
      {/* The accessible name stands here and not in aria-label: with one, axe wants the letter of the tile in it too. */}
      <span aria-hidden="true" className={cn('truncate text-lg font-semibold', text)}>
        {name}
      </span>
      <span className="sr-only">{uiTexts.homeLink(name)}</span>
    </a>
  );
}

// The name of the app (spec schillen, part C): in the column, the narrow bar, the top bar and the sheet. A link to the
// start screen, no heading and no menu item.
export function shellAppName(name: string | undefined, parts: AppNameParts): ReactNode {
  return name === undefined ? null : <AppName name={name} {...parts} />;
}

interface MenuSheetOptions {
  readonly nav: readonly NavItem<string>[];
  readonly appName?: string | undefined;
  readonly homeHref?: string;
  // The list "More" of the bottom menu: from below, with the items that are not in the bar.
  readonly bottom?: boolean;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}

// On narrow screens the navigation slides in over the screen: from the left all of it, from below the list "More". A
// click on a link closes the menu; the router navigates.
export function shellMenuSheet(options: MenuSheetOptions): ReactNode {
  return <MenuSheet {...options} />;
}

function MenuSheet({ nav, appName, homeHref = '/', bottom = false, open, onOpenChange }: MenuSheetOptions) {
  const uiTexts = useUiTexts();
  const dialog = { open, onOpenChange, closeLabel: uiTexts.close };
  const list = (
    <div
      onClickCapture={() => {
        onOpenChange(false);
      }}
    >
      {appName === undefined ? null : <div className="flex px-3 pt-3">{shellAppName(appName, { href: homeHref })}</div>}
      <Sidebar items={nav} />
    </div>
  );
  // Two elements, so check:catalog sees each variant as a literal.
  return bottom ? (
    <Dialog {...dialog} title={uiTexts.more} variant="sheet-bottom">
      {list}
    </Dialog>
  ) : (
    <Dialog {...dialog} title={uiTexts.mainMenu} variant="sheet">
      {list}
    </Dialog>
  );
}
