import type { ReactNode } from 'react';
import { uiTexts } from '../copy/ui.ts';
import { Button } from './button.tsx';
import { initials } from './avatar.tsx';
import { DropdownMenu, type MenuItem } from './dropdown-menu.tsx';

// Initialen voor de profielknop wonen bij Avatar (spec ui-weergave-basis/AC-5); her-export voor bestaande imports.
export { initials };

interface TopbarProps {
  readonly userName: string;
  readonly menuItems: readonly MenuItem[];
  // Links in de balk, bijv. de menuknop op smalle schermen (SidebarShell, TopbarShell).
  readonly start?: ReactNode;
  // Rechts, vóór het profielmenu: bijv. de themaschakelaar (SidebarShell, TopbarShell).
  readonly actions?: ReactNode;
}

// Profielmenu rechts (spec accountbeheer: knop met initialen, toegankelijke naam "Profielmenu" plus de initialen, zodat de
// zichtbare tekst in de naam staat; WCAG 2.5.3, axe label-content-name-mismatch).
export function Topbar({ userName, menuItems, start, actions }: TopbarProps) {
  const letters = initials(userName);
  return (
    <header className="flex min-h-shell-topbar items-center gap-2 border-shell-b bg-background px-3 print:hidden">
      {start}
      <div className="ms-auto flex items-center gap-1">
        {actions}
        <DropdownMenu
          items={menuItems}
          trigger={
            <Button variant="ghost" size="icon" aria-label={uiTexts.profileMenuLabel(letters)} className="rounded-full">
              <span
                aria-hidden="true"
                className="flex size-9 items-center justify-center rounded-full bg-secondary text-sm font-semibold text-secondary-foreground"
              >
                {letters}
              </span>
            </Button>
          }
        />
      </div>
    </header>
  );
}
