import { useCallback, useLayoutEffect, useMemo, useRef, type FocusEvent } from 'react';

// Where the focus was before it entered the messages (spec loading-and-messages). It goes back there when a message is
// closed with the keyboard (goBack), or when a message with the focus in it drops out of the list by the maximum.
export function useReturnFocus(toasts: readonly { readonly id: number }[]) {
  const origin = useRef<Element | null>(null);
  const inside = useRef<number | null>(null);

  const goBack = useCallback(() => {
    if (origin.current instanceof HTMLElement && origin.current.isConnected) origin.current.focus();
  }, []);

  // React sends no blur for an element that it removes; the focus then falls to the body.
  useLayoutEffect(() => {
    if (inside.current === null || toasts.some((toast) => toast.id === inside.current)) return;
    inside.current = null;
    if (document.activeElement === document.body) goBack();
  }, [toasts, goBack]);

  return useMemo(
    () => ({
      enter: (id: number, event: FocusEvent) => {
        const from: Element | null = event.relatedTarget;
        // Still inside: the window got the focus back.
        if (inside.current !== id && (from === null || from.closest('[data-toaster]') === null)) origin.current = from;
        inside.current = id;
      },
      // When the window loses the focus, the element stays the active one: that is no leaving.
      leave: (event: FocusEvent) => {
        if (document.activeElement !== event.target) inside.current = null;
      },
      // A message that is closed or cleared, or whose time ends, is not pushed out.
      forget: (id?: number) => {
        if (id === undefined || inside.current === id) inside.current = null;
      },
      goBack,
    }),
    [goBack],
  );
}

// A leaving message goes as long as the animations that really run on it take; without any, at once. No animation event
// is waited for, so it cannot get stuck in a hidden tab or with a duration of zero.
export function useLeaving(id: number, leaving: boolean, remove: (id: number) => void) {
  const card = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = card.current;
    if (!leaving || element === null) return;
    const animations = 'getAnimations' in element ? element.getAnimations() : [];
    const time = Math.max(0, ...animations.map((each) => Number(each.effect?.getComputedTiming().endTime ?? 0)));
    if (time === 0) {
      remove(id);
      return;
    }
    const timer = setTimeout(() => {
      remove(id);
    }, time);
    return () => {
      clearTimeout(timer);
    };
  }, [id, leaving, remove]);
  return card;
}
