import type { ReactNode, Ref } from 'react';
import { Button } from './button.tsx';
import { cn } from './cn.ts';
import { initials } from './avatar.tsx';
import { DropdownMenu, type MenuItem } from './dropdown-menu.tsx';
import { useUiTexts } from './ui-language.tsx';

// Initials for the profile button live with Avatar (spec ui-weergave-basis/AC-5); re-export for existing imports.
export { initials };

// The classes of a shell that places the bar elsewhere (spec schillen, part C): of the bar itself and of the group with
// actions and profile menu at its end.
interface BarLook {
  readonly header: string;
  readonly end: string;
}

const PLAIN_BAR: BarLook = { header: 'gap-2 border-shell-b bg-background px-3', end: 'gap-1' };

interface TopbarProps {
  readonly userName: string;
  readonly menuItems: readonly MenuItem[];
  // Left in the bar, e.g. the menu button on narrow screens (SidebarShell, TopbarShell).
  readonly start?: ReactNode;
  // Right, before the profile menu: e.g. the theme switch (SidebarShell, TopbarShell).
  readonly actions?: ReactNode;
  readonly look?: BarLook;
  // For a shell that reads the height of the bar.
  readonly ref?: Ref<HTMLElement>;
}

// Profile menu on the right (spec accountbeheer: a button with initials, accessible name "Profielmenu" plus the
// initials, so the visible text is in the name; WCAG 2.5.3, axe label-content-name-mismatch).
/** @purpose Bar at the top of every screen with the profile menu. Also: header, app bar, account menu, user menu. */
export function Topbar({ userName, menuItems, start, actions, look = PLAIN_BAR, ref }: TopbarProps) {
  const letters = initials(userName);
  const uiTexts = useUiTexts();
  return (
    <header ref={ref} className={cn('flex min-h-shell-topbar flex-wrap items-center print:hidden', look.header)}>
      {start}
      <div className={cn('ms-auto flex items-center', look.end)}>
        {actions}
        <DropdownMenu
          items={menuItems}
          trigger={
            <Button variant="ghost" size="icon" aria-label={uiTexts.profileMenuLabel(letters)}>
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
