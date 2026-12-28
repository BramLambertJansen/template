import { Menu } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from './button.tsx';
import { Dialog } from './dialog.tsx';
import { Sidebar, type NavItem } from './sidebar.tsx';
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
