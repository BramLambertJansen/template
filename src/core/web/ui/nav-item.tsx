import type { LucideIcon } from 'lucide-react';
import type { FocusEvent, ReactNode } from 'react';
import { navCounter, type NavCounter } from './nav-counter.tsx';
import { NavLink } from './nav-link.tsx';

// One item of the main menu (spec schillen, part C): its data, and how the Sidebar draws it, wide or collapsed. Plain
// functions, like those of shell-menu.tsx: Sidebar is the component in the catalogue.
export interface NavItem<Permission extends string> {
  readonly label: string;
  readonly href: string;
  readonly permission: Permission;
  readonly icon?: LucideIcon;
  // The heading the item stands under in the side menu; the top menu has no headings.
  readonly group?: string;
  // What waits behind the item, e.g. { value: 2, label: '2 almost empty' }; an app fills it from a query.
  readonly counter?: NavCounter | undefined;
}

export type TipCause = 'hover' | 'focus';

// The tip of a collapsed column, which the Sidebar holds: one for the whole column. `id` names what it stands at (the
// href of an item).
export interface NavTip {
  readonly tip: { readonly id: string; readonly top: number; readonly left: number } | null;
  readonly show: (id: string, item: Element, by: TipCause) => void;
  readonly leave: (by: TipCause) => void;
}

// What an element of the column takes so that its tip shows on hover and on keyboard focus.
export function navTipHandlers({ show, leave }: NavTip, id: string) {
  return {
    onPointerEnter: (event: { readonly currentTarget: Element }) => {
      show(id, event.currentTarget, 'hover');
    },
    onPointerLeave: () => {
      leave('hover');
    },
    onFocus: (event: FocusEvent) => {
      if (event.currentTarget.matches(':focus-visible')) show(id, event.currentTarget, 'focus');
    },
    onBlur: () => {
      leave('focus');
    },
  };
}

// The tip itself, inside its element, so the pointer can move onto it.
export function navTipBubble({ tip }: NavTip, id: string, label: string): ReactNode {
  if (tip?.id !== id) return null;
  return (
    <span
      aria-hidden="true"
      data-nav-tip=""
      className="fixed z-dropdown -translate-y-1/2 ps-3"
      style={{ top: tip.top, left: tip.left }}
    >
      <span className="block rounded-control bg-primary px-3 py-1.5 text-sm font-medium whitespace-nowrap text-primary-foreground">
        {label}
      </span>
    </span>
  );
}

// The icon (or the first letter of the name), the name only for screen readers and as a tip, the counter on the corner
// of the icon.
function collapsedItem(item: NavItem<string>, tip: NavTip): ReactNode {
  const { label, href, icon: Icon, counter } = item;
  return (
    <NavLink key={href} href={href} className="relative justify-center px-0" {...navTipHandlers(tip, href)}>
      {Icon === undefined ? (
        <span aria-hidden="true" className="flex size-5 items-center justify-center text-base font-semibold">
          {Array.from(label)[0]}
        </span>
      ) : (
        <Icon aria-hidden="true" />
      )}
      <span className="sr-only">{label}</span>
      {navCounter(counter, 'corner')}
      {navTipBubble(tip, href, label)}
    </NavLink>
  );
}

// tip: the collapsed column, or undefined for the wide list.
export function sideItem(item: NavItem<string>, tip: NavTip | undefined): ReactNode {
  if (tip !== undefined) return collapsedItem(item, tip);
  const { label, href, icon: Icon, counter } = item;
  return (
    <NavLink key={href} href={href}>
      {Icon === undefined ? null : <Icon aria-hidden="true" />}
      {label}
      {navCounter(counter)}
    </NavLink>
  );
}
