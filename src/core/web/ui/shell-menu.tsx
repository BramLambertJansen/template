import { Menu, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from './button.tsx';
import { cn } from './cn.ts';
import { Dialog } from './dialog.tsx';
import { Sidebar, type NavItem } from './sidebar.tsx';
import type { UiTexts } from '../copy/ui.ts';
import { useUiTexts } from './ui-language.tsx';

// Shared by SidebarShell and TopbarShell (spec schillen): the menu button in the bar and the sheet with all items it
// opens. Plain functions, not components: the shells are the components in the catalogue. The two private components
// below exist only to read the texts of the provider.

function MenuButton({ onOpen, className }: { readonly onOpen: () => void; readonly className: string }) {
  const uiTexts = useUiTexts();
  return (
    <Button variant="ghost" size="icon" aria-label={uiTexts.openMenu} className={className} onClick={onOpen}>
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
}

// One button for both states, so the focus stays on it.
export function shellCollapseButton({ collapsed, onToggle, texts }: CollapseState): ReactNode {
  const Icon = collapsed ? PanelLeftOpen : PanelLeftClose;
  return (
    <div className="px-3 pt-1">
      <Button
        variant="ghost"
        className={cn('w-full [&_svg]:size-5', collapsed ? 'px-0' : 'justify-start gap-3 px-4')}
        aria-expanded={!collapsed}
        onClick={onToggle}
      >
        <Icon aria-hidden="true" />
        <span className={collapsed ? 'sr-only' : undefined}>{collapsed ? texts.expandMenu : texts.collapseMenu}</span>
      </Button>
    </div>
  );
}

interface AppNameParts {
  // Classes of the tile with the first letter, and of the name beside it.
  readonly tile?: string;
  readonly text?: string | undefined;
}

// The name of the app (spec schillen, part C): at the top of the side menu and at the start of the top bar. Text, no link
// and no heading.
export function shellAppName(name: string | undefined, { tile, text }: AppNameParts = {}): ReactNode {
  if (name === undefined) return null;
  return (
    <div data-app-name="" className="flex min-w-0 items-center gap-3">
      <span
        aria-hidden="true"
        className={cn(
          'flex size-control shrink-0 items-center justify-center rounded-control bg-primary font-semibold text-primary-foreground',
          tile,
        )}
      >
        {Array.from(name)[0]}
      </span>
      <span className={cn('truncate text-lg font-semibold', text)}>{name}</span>
    </div>
  );
}

interface MenuSheetOptions {
  readonly nav: readonly NavItem<string>[];
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}

// On narrow screens the navigation slides in from the left over the screen. A click on a link closes the menu; the
// router navigates.
export function shellMenuSheet(options: MenuSheetOptions): ReactNode {
  return <MenuSheet {...options} />;
}

function MenuSheet({ nav, open, onOpenChange }: MenuSheetOptions) {
  const uiTexts = useUiTexts();
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={uiTexts.mainMenu} closeLabel={uiTexts.close} variant="sheet">
      <div
        onClickCapture={() => {
          onOpenChange(false);
        }}
      >
        <Sidebar items={nav} />
      </div>
    </Dialog>
  );
}
