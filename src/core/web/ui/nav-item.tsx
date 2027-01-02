import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from './cn.ts';
import { navCounter, type NavCounter } from './nav-counter.tsx';
import { NavLink } from './nav-link.tsx';
import { TIP_BUBBLE, tipFocusHandlers, tipHoverHandlers, type NavTip } from './tip.tsx';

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

// What an element of the column takes so that its tip shows on hover and on keyboard focus. The Sidebar holds one tip for
// the whole column; its id is the href of an item.
export function navTipHandlers(tip: NavTip, id: string) {
  return { ...tipHoverHandlers(tip, id), ...tipFocusHandlers(tip, id) };
}

// The tip itself, beside its item and computed from it, so the scrolling list does not cut it off. It stands inside the
// element, so the pointer can move onto it.
export function navTipBubble({ tip }: NavTip, id: string, label: string): ReactNode {
  if (tip?.id !== id) return null;
  return (
    <span
      aria-hidden="true"
      data-nav-tip=""
      className="fixed z-dropdown -translate-y-1/2 ps-3"
      style={{ top: tip.top, left: tip.left }}
    >
      <span className={cn(TIP_BUBBLE, 'block px-3 py-1.5')}>{label}</span>
    </span>
  );
}

// The icon, or the first letter of the name where there is none (collapsed column and bottom menu).
export function navIcon({ label, icon: Icon }: NavItem<string>): ReactNode {
  return Icon === undefined ? (
    <span aria-hidden="true" className="flex size-5 items-center justify-center text-base font-semibold">
      {Array.from(label)[0]}
    </span>
  ) : (
    <Icon aria-hidden="true" />
  );
}

// The icon, the name only for screen readers and as a tip, the counter on the corner of the icon.
function collapsedItem(item: NavItem<string>, tip: NavTip): ReactNode {
  const { label, href, counter } = item;
  return (
    <NavLink key={href} href={href} className="relative justify-center px-0" {...navTipHandlers(tip, href)}>
      {navIcon(item)}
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
