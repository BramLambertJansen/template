import { useRouter, useRouterState } from '@tanstack/react-router';
import type { ComponentProps, MouseEvent } from 'react';
import { cn } from './cn.ts';
import { followInternalLink } from './internal-link.ts';

interface CurrentLocation {
  readonly pathname: string;
  readonly searchStr: string;
}

// Is href the current page? Without a query: the same path or a subpath. With a query (spec schillen/AC-18): the same
// path and every parameter from href has the same value in the URL; other parameters in the URL do not count.
export function isActiveHref(href: string, { pathname, searchStr }: CurrentLocation): boolean {
  const queryAt = href.indexOf('?');
  if (queryAt === -1) return pathname === href || (href !== '/' && pathname.startsWith(`${href}/`));
  if (pathname !== href.slice(0, queryAt)) return false;
  const current = new URLSearchParams(searchStr);
  return [...new URLSearchParams(href.slice(queryAt + 1))].every(([key, value]) => current.getAll(key).includes(value));
}

// The current location for isActiveHref, from the router.
export function useIsActiveHref(): (href: string) => boolean {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const searchStr = useRouterState({ select: (state) => state.location.searchStr });
  return (href) => isActiveHref(href, { pathname, searchStr });
}

// A "More" button whose list holds the current page looks like that page.
export const MORE_ACTIVE =
  'data-[active=true]:bg-primary data-[active=true]:bg-button-image data-[active=true]:text-primary-foreground ' +
  'forced-colors:data-[active=true]:border-2';

// Link within the app via the router (no full reload). With href: core does not know the typed routes of the app.
// aria-current="page" on the active link (also for a subpage of it; with a query in href: see isActiveHref).
/** @purpose Links to a page in a menu and marks the current one. Also: navigation item, active link, menu entry. */
export function NavLink({ href, className, onClick, ...props }: ComponentProps<'a'> & { readonly href: string }) {
  const router = useRouter();
  const active = useIsActiveHref()(href);

  const follow = (event: MouseEvent<HTMLAnchorElement>) => {
    followInternalLink(event, onClick, () => void router.navigate({ href }));
  };

  return (
    <a
      href={href}
      aria-current={active ? 'page' : undefined}
      onClick={follow}
      className={cn(
        'flex min-h-control items-center gap-3 rounded-button px-4 text-sm font-medium text-sidebar-foreground',
        'hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:outline-none focus-visible:ring-2',
        'focus-visible:ring-ring [&_svg]:size-5 [&_svg]:shrink-0',
        // The current page looks like the primary button, also on hover. Its shadow is a box-shadow, as the focus ring is:
        // with focus the ring takes its place. High contrast mode drops the fill: there a border marks it.
        'aria-[current=page]:bg-primary aria-[current=page]:bg-button-image aria-[current=page]:text-primary-foreground',
        'aria-[current=page]:not-focus-visible:shadow-button forced-colors:aria-[current=page]:border-2',
        className,
      )}
      {...props}
    />
  );
}
