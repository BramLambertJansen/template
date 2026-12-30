import type { ReactNode } from 'react';
import { Button } from './button.tsx';
import { initials } from './avatar.tsx';
import { DropdownMenu, type MenuItem } from './dropdown-menu.tsx';
import { useUiTexts } from './ui-language.tsx';

// Initials for the profile button live with Avatar (spec ui-weergave-basis/AC-5); re-export for existing imports.
export { initials };

interface TopbarProps {
  readonly userName: string;
  readonly menuItems: readonly MenuItem[];
  // Left in the bar, e.g. the menu button on narrow screens (SidebarShell, TopbarShell).
  readonly start?: ReactNode;
  // Right, before the profile menu: e.g. the theme switch (SidebarShell, TopbarShell).
  readonly actions?: ReactNode;
}

// Profile menu on the right (spec accountbeheer: a button with initials, accessible name "Profielmenu" plus the
// initials, so the visible text is in the name; WCAG 2.5.3, axe label-content-name-mismatch).
/** @purpose Bar at the top of every screen with the profile menu. Also: header, app bar, account menu, user menu. */
export function Topbar({ userName, menuItems, start, actions }: TopbarProps) {
  const letters = initials(userName);
  const uiTexts = useUiTexts();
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
