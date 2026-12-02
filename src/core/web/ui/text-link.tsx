import { useRouter } from '@tanstack/react-router';
import type { ComponentProps, MouseEvent } from 'react';
import { cn } from './cn.ts';
import { followInternalLink } from './internal-link.ts';

// Recept (spec text-link/AC-3): onderstreept (niet alleen kleur), de focusring van de kit, 44 px aanraakdoel en geen
// uitrekken in een flex-kolom. De linkkleur --primary staat in de contrasttests (AC-4).
export const textLinkClasses =
  'inline-flex min-h-control items-center self-start rounded-sm text-sm font-medium text-primary underline ' +
  'underline-offset-4 hover:decoration-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ' +
  'focus-visible:ring-offset-2 focus-visible:ring-offset-background';

// Een zelfstandige link naar een pagina binnen de app (spec text-link). Met href: core kent de getypte routes van de app
// niet. Voor de navigatie: NavLink; voor een hoofdactie: Button asChild.
export function TextLink({ href, className, onClick, ...props }: ComponentProps<'a'> & { readonly href: string }) {
  const router = useRouter();
  const follow = (event: MouseEvent<HTMLAnchorElement>) => {
    followInternalLink(event, onClick, () => void router.navigate({ href }));
  };
  return <a href={href} onClick={follow} className={cn(textLinkClasses, className)} {...props} />;
}
