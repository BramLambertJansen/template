import { Menu } from 'lucide-react';
import type { ReactNode } from 'react';
import { uiTexts } from '../copy/ui.ts';
import { Button } from './button.tsx';
import { Dialog } from './dialog.tsx';
import { Sidebar, type NavItem } from './sidebar.tsx';

// Shared by SidebarShell and TopbarShell (spec schillen): the menu button in the bar and the sheet with all items it
// opens. Plain functions, not components: the shells are the components in the catalogue.

export function shellMenuButton(onOpen: () => void, className: string): ReactNode {
  return (
    <Button variant="ghost" size="icon" aria-label={uiTexts.openMenu} className={className} onClick={onOpen}>
      <Menu aria-hidden="true" />
    </Button>
  );
}

interface MenuSheetOptions {
  readonly nav: readonly NavItem<string>[];
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}

// On narrow screens the navigation slides in from the left over the screen. A click on a link closes the menu; the
// router navigates.
export function shellMenuSheet({ nav, open, onOpenChange }: MenuSheetOptions): ReactNode {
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
