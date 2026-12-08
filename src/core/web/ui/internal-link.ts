import type { MouseEvent } from 'react';

// Shared click handling of NavLink and TextLink (spec text-link/AC-2): first the own onClick, then navigate via the
// router, unless the click is modified (key, other mouse button), the link has its own target or download, or the
// onClick already prevented the default action. Then the browser handles the click itself.
export function followInternalLink(
  event: MouseEvent<HTMLAnchorElement>,
  onClick: ((event: MouseEvent<HTMLAnchorElement>) => void) | undefined,
  navigate: () => void,
): void {
  onClick?.(event);
  const modified = event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0;
  const target = event.currentTarget.target;
  const native = (target !== '' && target.toLowerCase() !== '_self') || event.currentTarget.hasAttribute('download');
  if (event.defaultPrevented || modified || native) return;
  event.preventDefault();
  navigate();
}
