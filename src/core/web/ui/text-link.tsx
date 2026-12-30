import { useRouter } from '@tanstack/react-router';
import type { ComponentProps, MouseEvent } from 'react';
import { cn } from './cn.ts';
import { followInternalLink } from './internal-link.ts';

// Recipe (spec text-link/AC-3): underlined (not colour alone), the focus ring of the kit, a 44 px touch target and no
// stretching in a flex column. The link colour --primary is in the contrast tests (AC-4).
export const textLinkClasses =
  'inline-flex min-h-control items-center self-start rounded-sm text-sm font-medium text-primary underline ' +
  'underline-offset-4 hover:decoration-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ' +
  'focus-visible:ring-offset-2 focus-visible:ring-offset-background';

// A standalone link to a page within the app (spec text-link). With href: core does not know the typed routes of the
// app. For navigation: NavLink; for a primary action: Button asChild.
/** @purpose Underlined link on its own, not inside a sentence, to another page of the app. Also: anchor, hyperlink, navigate. */
export function TextLink({ href, className, onClick, ...props }: ComponentProps<'a'> & { readonly href: string }) {
  const router = useRouter();
  const follow = (event: MouseEvent<HTMLAnchorElement>) => {
    followInternalLink(event, onClick, () => void router.navigate({ href }));
  };
  return <a href={href} onClick={follow} className={cn(textLinkClasses, className)} {...props} />;
}
