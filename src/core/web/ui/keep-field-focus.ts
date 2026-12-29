import type { PointerEvent } from 'react';

// On pointerdown of a button that closes a form. Blur validation can insert error text between pointerdown and click and
// move the button off the pointer, so the click misses. This keeps the field focused until the click. With the focus
// outside a form nothing validates, and the button takes the focus as usual, so that a dialog it opens returns it there.
export function keepFieldFocus(event: PointerEvent): void {
  if (event.button === 0 && document.activeElement?.closest('form')) event.preventDefault();
}
