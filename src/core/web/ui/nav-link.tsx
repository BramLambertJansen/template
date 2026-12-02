import { useRouter, useRouterState } from '@tanstack/react-router';
import type { ComponentProps, MouseEvent } from 'react';
import { cn } from './cn.ts';
import { followInternalLink } from './internal-link.ts';

interface CurrentLocation {
  readonly pathname: string;
  readonly searchStr: string;
}

// Is href de huidige pagina? Zonder query: hetzelfde pad of een subpad. Met query (spec schillen/AC-18): hetzelfde pad en
// elke parameter uit href heeft dezelfde waarde in de URL; andere parameters in de URL tellen niet mee.
export function isActiveHref(href: string, { pathname, searchStr }: CurrentLocation): boolean {
  const queryAt = href.indexOf('?');
  if (queryAt === -1) return pathname === href || (href !== '/' && pathname.startsWith(`${href}/`));
  if (pathname !== href.slice(0, queryAt)) return false;
  const current = new URLSearchParams(searchStr);
  return [...new URLSearchParams(href.slice(queryAt + 1))].every(([key, value]) => current.getAll(key).includes(value));
}

// De huidige locatie voor isActiveHref, uit de router.
export function useIsActiveHref(): (href: string) => boolean {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const searchStr = useRouterState({ select: (state) => state.location.searchStr });
  return (href) => isActiveHref(href, { pathname, searchStr });
}

// Link binnen de app via de router (geen volledige herlaad). Met href: core kent de getypte routes van de app niet.
// aria-current="page" op de actieve link (ook voor een subpagina daarvan; met query in href: zie isActiveHref).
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
        'flex min-h-control items-center gap-3 rounded-md px-3 text-sm font-medium text-sidebar-foreground',
        'hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:outline-none focus-visible:ring-2',
        'focus-visible:ring-ring aria-[current=page]:bg-sidebar-accent aria-[current=page]:text-sidebar-accent-foreground',
        '[&_svg]:size-4 [&_svg]:shrink-0',
        className,
      )}
      {...props}
    />
  );
}
