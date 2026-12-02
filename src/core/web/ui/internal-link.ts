import type { MouseEvent } from 'react';

// Gedeelde klikafhandeling van NavLink en TextLink (spec text-link/AC-2): eerst de eigen onClick, daarna via de router
// navigeren, tenzij de klik gewijzigd is (toets, andere muisknop), de link een eigen target of download heeft, of de
// onClick de standaardactie al voorkwam. Dan handelt de browser de klik zelf af.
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
