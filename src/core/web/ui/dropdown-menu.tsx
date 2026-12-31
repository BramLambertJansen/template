import * as Menu from '@radix-ui/react-dropdown-menu';
import type { ReactNode } from 'react';
import { cn } from './cn.ts';
import { navCounter, type NavCounter } from './nav-counter.tsx';

// Menu with keyboard support (arrows, Enter, Esc; focus back on the button). modal={false}: the modal variant locks
// scrolling with an inline <style>, which the CSP blocks (framework §6).

export interface MenuItem {
  readonly label: string;
  readonly onSelect: () => void;
  readonly disabled?: boolean;
  readonly busy?: boolean;
  readonly busyLabel?: string;
  // The current page (navigation in a menu, such as "Meer" in TopbarShell): aria-current="page" and the active style.
  readonly current?: boolean;
  // As on a NavItem: a number at the end of the row, with what it counts in the accessible name.
  readonly counter?: NavCounter | undefined;
}

interface DropdownMenuProps {
  readonly trigger: ReactNode;
  readonly items: readonly MenuItem[];
  readonly align?: 'start' | 'end';
}

/** @purpose Opens a list of actions from a button, for example on a row. Also: choices, overflow, context menu, more options, kebab. */
export function DropdownMenu({ trigger, items, align = 'end' }: DropdownMenuProps) {
  return (
    <Menu.Root modal={false}>
      <Menu.Trigger asChild>{trigger}</Menu.Trigger>
      <Menu.Portal>
        <Menu.Content align={align} sideOffset={4} className="popup z-dropdown min-w-48 p-1.5">
          {items.map((item) => (
            <Menu.Item
              key={item.label}
              disabled={item.disabled ?? false}
              aria-disabled={item.busy || item.disabled || undefined}
              aria-busy={item.busy || undefined}
              aria-current={item.current === true ? 'page' : undefined}
              onSelect={(event) => {
                if (item.busy || item.disabled) event.preventDefault();
                else item.onSelect();
              }}
              className={cn(
                'popup-item flex min-h-control cursor-default items-center gap-3 px-3 text-sm font-medium outline-none select-none',
                'data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground',
                'aria-[current=page]:font-semibold',
                'data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50 aria-busy:cursor-wait',
              )}
            >
              {item.busy ? (item.busyLabel ?? item.label) : item.label}
              {navCounter(item.counter)}
            </Menu.Item>
          ))}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}
