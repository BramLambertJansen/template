import { useEffect, useState, type FocusEvent } from 'react';

// The tip of a button or item that shows no words: the collapsed side menu (nav-item.tsx, shell-menu.tsx) and the row
// buttons (row-actions.tsx) share the state, the handlers and the look of the bubble. Where it stands is theirs.

export type TipCause = 'hover' | 'focus';

export const TIP_BUBBLE = 'rounded-control bg-primary text-sm font-medium whitespace-nowrap text-primary-foreground';

// One tip per holder (a column, the actions of a row). `id` names what it stands at; top and left are the place beside
// the element, for a holder that places it itself.
export interface NavTip {
  readonly tip: { readonly id: string; readonly top: number; readonly left: number } | null;
  readonly show: (id: string, item: Element, by: TipCause) => void;
  readonly leave: (by: TipCause) => void;
}

export function tipHoverHandlers(tip: NavTip, id: string) {
  return {
    onPointerEnter: (event: { readonly currentTarget: Element }) => {
      tip.show(id, event.currentTarget, 'hover');
    },
    onPointerLeave: () => {
      tip.leave('hover');
    },
  };
}

export function tipFocusHandlers(tip: NavTip, id: string) {
  return {
    onFocus: (event: FocusEvent) => {
      if (event.currentTarget.matches(':focus-visible')) tip.show(id, event.currentTarget, 'focus');
    },
    onBlur: () => {
      tip.leave('focus');
    },
  };
}

interface TipState {
  readonly id: string;
  readonly item: Element;
  readonly hover: boolean;
  readonly focus: boolean;
  readonly top: number;
  readonly left: number;
}

function placeOf(item: Element) {
  const rect = item.getBoundingClientRect();
  return { top: rect.top + rect.height / 2, left: rect.right };
}

// A tip shows on hover and on keyboard focus; both count for the same id, so when the pointer leaves, a tip of the focus
// stays. Escape hides it without moving the focus. A tip that its holder places at top and left is computed once:
// scrolling hides a tip of the pointer, a tip of the focus moves with its item. An anchored tip (CSS keeps it at its
// element) needs neither.
export function useNavTip({ anchored = false }: { readonly anchored?: boolean } = {}): NavTip {
  const [tip, setTip] = useState<TipState | null>(null);
  const show = (id: string, item: Element, by: TipCause) => {
    setTip((now) => {
      const same = now?.id === id ? now : { hover: false, focus: false };
      return { ...same, [by]: true, id, item, ...placeOf(item) };
    });
  };
  const leave = (by: TipCause) => {
    setTip((now) => {
      if (now === null) return null;
      const next = { ...now, [by]: false };
      return next.hover || next.focus ? next : null;
    });
  };
  const shown = tip !== null;
  useEffect(() => {
    if (!shown) return;
    const follow = () => {
      setTip((now) => (now?.focus === true ? { ...now, hover: false, ...placeOf(now.item) } : null));
    };
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setTip(null);
    };
    if (!anchored) {
      window.addEventListener('scroll', follow, true);
      window.addEventListener('resize', follow);
    }
    document.addEventListener('keydown', dismiss);
    return () => {
      window.removeEventListener('scroll', follow, true);
      window.removeEventListener('resize', follow);
      document.removeEventListener('keydown', dismiss);
    };
  }, [shown, anchored]);
  return { tip, show, leave };
}
