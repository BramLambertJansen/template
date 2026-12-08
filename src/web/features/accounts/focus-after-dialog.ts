import type { RefObject } from 'react';

// Setting focus after closing a dialog (spec accountbeheer-uitbreiding, focus order). A native <dialog> on close()
// returns the focus to the element that had the focus before showModal. After a choice in the "Acties" menu that is the
// menu item, which is then already out of the DOM: the focus falls on body. As long as the dialog is open modally, the
// rest of the page is inert and the browser ignores focus(). Hence only in the next frame: after a discrete update
// (click, Esc) the Dialog has then run its effect (close()). If the closing comes from a promise (no discrete update),
// call this only from an effect after the commit that removes the dialog. The target is read only in the frame, so a
// row that went away in the meantime does nothing.
export function focusAfterDialog(target: RefObject<HTMLElement | null>): void {
  requestAnimationFrame(() => {
    target.current?.focus();
  });
}
