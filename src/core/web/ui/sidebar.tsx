import { useEffect, useId, useState, type ReactNode } from 'react';
import type { CanActor } from '../../shared/can.ts';
import { cn } from './cn.ts';
import { sideItem, type NavItem, type NavTip, type TipCause } from './nav-item.tsx';
import { useUiTexts } from './ui-language.tsx';

// Navigation per role (ADR 0040): the app registers items with a permission; the sidebar shows only what can() allows.
// Hiding is convenience, not security: the guard of the route and the API remain the check.
export type { NavItem };

export function visibleNavItems<Permission extends string>(
  items: readonly NavItem<Permission>[],
  actor: CanActor | null,
  can: (actor: CanActor | null, permission: Permission) => boolean,
): NavItem<Permission>[] {
  return items.filter((item) => can(actor, item.permission));
}

// First the items without a group, then each group in the order in which it first appears.
function byGroup(items: readonly NavItem<string>[]) {
  const loose = items.filter((item) => item.group === undefined);
  const names = [...new Set(items.flatMap((item) => (item.group === undefined ? [] : [item.group])))];
  return { loose, groups: names.map((name) => ({ name, items: items.filter((item) => item.group === name) })) };
}

interface TipState {
  readonly id: string;
  readonly item: Element;
  readonly hover: boolean;
  readonly focus: boolean;
  readonly top: number;
  readonly left: number;
}

function placeOf(item: Element) {
  const rect = item.getBoundingClientRect();
  return { top: rect.top + rect.height / 2, left: rect.right };
}

// The name of a collapsed item: beside the item and computed from it, so the scrolling list does not cut it off. It shows
// on hover and on keyboard focus, and stays while the pointer is on it (it stands inside the link). Escape hides it
// without moving the focus; scrolling hides a tip of the pointer, a tip of the focus moves with its item.
function useNavTip(): NavTip {
  const [tip, setTip] = useState<TipState | null>(null);
  const show = (id: string, item: Element, by: TipCause) => {
    setTip((now) => {
      const same = now?.item === item ? now : { hover: false, focus: false };
      return { ...same, [by]: true, id, item, ...placeOf(item) };
    });
  };
  const leave = (by: TipCause) => {
    setTip((now) => {
      if (now === null) return null;
      const next = { ...now, [by]: false };
      return next.hover || next.focus ? next : null;
    });
  };
  const shown = tip !== null;
  useEffect(() => {
    if (!shown) return;
    const follow = () => {
      setTip((now) => (now?.focus === true ? { ...now, hover: false, ...placeOf(now.item) } : null));
    };
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setTip(null);
    };
    window.addEventListener('scroll', follow, true);
    window.addEventListener('resize', follow);
    document.addEventListener('keydown', dismiss);
    return () => {
      window.removeEventListener('scroll', follow, true);
      window.removeEventListener('resize', follow);
      document.removeEventListener('keydown', dismiss);
    };
  }, [shown]);
  return { tip, show, leave };
}

interface SidebarProps {
  readonly items: readonly NavItem<string>[];
  // Icons only, with the name as a tip (the collapsed column of SidebarShell).
  readonly collapsed?: boolean;
  readonly className?: string;
  // What stands below the list and shares its tip (the collapse button of SidebarShell).
  readonly below?: (tip: NavTip | undefined) => ReactNode;
}

/** @purpose Lists the main menu links of the app in a column. Also: navigation, side menu, nav, drawer. */
export function Sidebar({ items, collapsed = false, className, below }: SidebarProps) {
  const uiTexts = useUiTexts();
  const headingId = useId();
  const navTip = useNavTip();
  const tip = collapsed ? navTip : undefined;
  const { loose, groups } = byGroup(items);
  return (
    <>
      {/* relative: the sr-only texts are absolute and would else make the column around a scrolling list scroll. */}
      <nav
        aria-label={uiTexts.mainMenu}
        className={cn('relative flex flex-col gap-shell-nav p-3 print:hidden', className)}
      >
        {loose.map((item) => sideItem(item, tip))}
        {groups.map((group, index) => (
          <div
            key={group.name}
            role="group"
            aria-labelledby={`${headingId}${String(index)}`}
            className="flex flex-col gap-shell-nav"
          >
            {/* Collapsed, a line stands where the heading was; the heading stays for screen readers. */}
            {collapsed ? <div aria-hidden="true" className="mx-2 my-2 border-t" /> : null}
            <div
              id={`${headingId}${String(index)}`}
              className={collapsed ? 'sr-only' : 'px-4 pt-4 pb-1 text-sm text-muted-foreground'}
            >
              {group.name}
            </div>
            {group.items.map((item) => sideItem(item, tip))}
          </div>
        ))}
      </nav>
      {below?.(tip)}
    </>
  );
}
