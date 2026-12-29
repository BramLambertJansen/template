import type { PointerEvent } from 'react';

// For a button that closes or leaves a form. Blur validation can insert error text between pointerdown and click and move
// the button off the pointer, so the click misses. This keeps the field focused until the click.
export function keepFocus(event: PointerEvent): void {
  if (event.button === 0) event.preventDefault();
}
