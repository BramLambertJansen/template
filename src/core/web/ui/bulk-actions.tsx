import { useEffect, useRef, type ReactNode } from 'react';
import { assert } from '#core/shared/assert.ts';
import { Button } from './button.tsx';

export interface BulkActionsProps {
  readonly selectedCount: number;
  readonly summary: string;
  readonly label: string;
  readonly clearLabel: string;
  readonly onClear: () => void;
  readonly busy?: boolean;
  readonly children: ReactNode;
  // bottom: the bar stays at the bottom of the window, and without a selection only its status line is there.
  readonly placement?: 'inline' | 'bottom';
}

/** @purpose Holds the buttons that act on all selected items at once. Also: batch, multi select, selection bar, chosen rows, mass delete. */
export function BulkActions({
  selectedCount,
  summary,
  label,
  clearLabel,
  onClear,
  busy = false,
  children,
  placement = 'inline',
}: BulkActionsProps) {
  assert(Number.isSafeInteger(selectedCount) && selectedCount >= 0, 'BulkActions needs a non-negative integer count');
  const bar = useBottomBar(placement === 'bottom' && selectedCount > 0);
  const blocked = busy || selectedCount === 0;
  const actions = { label, clearLabel, onClear, blocked, children };
  if (placement === 'bottom') {
    // The same elements with and without a selection, so the status line that announces the first one stays.
    const shown = selectedCount > 0;
    return (
      <div
        ref={bar}
        className={
          shown
            ? // An edge and the shadow of something that floats: it stands over rows of the same color as itself.
              'sticky bottom-bulk-actions z-sticky flex flex-wrap items-center justify-between gap-2 rounded-card border bg-popover p-3 text-popover-foreground shadow-dialog large-text:gap-1 large-text:p-2'
            : undefined
        }
        aria-busy={shown ? busy : undefined}
      >
        <p role="status" className={shown ? 'text-base font-semibold' : 'sr-only'}>
          {summary}
        </p>
        {shown ? selectionButtons(actions) : null}
      </div>
    );
  }
  return (
    <div
      className="surface flex flex-col gap-3 rounded-card border-card-width bg-card p-6 text-card-foreground"
      aria-busy={busy}
    >
      <p role="status" className="text-sm font-medium">
        {summary}
      </p>
      {selectionButtons(actions)}
    </div>
  );
}

// A piece of BulkActions, not a component of its own: lower case, so the catalogue does not list it.
function selectionButtons({
  label,
  clearLabel,
  onClear,
  blocked,
  children,
}: Pick<BulkActionsProps, 'label' | 'clearLabel' | 'onClear' | 'children'> & { readonly blocked: boolean }) {
  return (
    <fieldset
      disabled={blocked}
      aria-label={label}
      className="flex min-w-0 flex-wrap gap-2"
      onClickCapture={(event) => {
        if (blocked) {
          event.preventDefault();
          event.stopPropagation();
        }
      }}
    >
      <Button variant="outline" onClick={onClear}>
        {clearLabel}
      </Button>
      {children}
    </fieldset>
  );
}

// While the bar shows, the document knows the room it takes (styles/index.css): its height as scroll padding, so a
// focused element stays clear of it (WCAG 2.4.11), and how high it reaches from the bottom of the window as the place of
// the messages. Measured again on a scroll, because at the end of the page the bar stands higher than the bottom of the
// window, and on a change of size of the bar or its parent. A bar in a hidden panel (Tabs) takes no room, and one that
// scrolled to the upper half moves no message.
function useBottomBar(shown: boolean) {
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = bar.current;
    if (!shown || element === null) return;
    const root = document.documentElement;
    const release = () => {
      root.removeAttribute('data-bottom-bar');
      root.style.removeProperty('--bottom-bar-height');
      root.style.removeProperty('--bottom-bar-room');
    };
    const measure = () => {
      if (element.closest('[hidden]') !== null) {
        release();
        return;
      }
      const { top, bottom } = element.getBoundingClientRect();
      const half = root.clientHeight / 2;
      const reach = bottom > half ? Math.max(root.clientHeight - top, 0) : 0;
      root.setAttribute('data-bottom-bar', '');
      root.style.setProperty('--bottom-bar-height', `calc(${String(element.offsetHeight)}px + 1.5rem)`);
      root.style.setProperty('--bottom-bar-room', `calc(${String(Math.round(reach))}px + 0.75rem)`);
    };
    measure();
    window.addEventListener('scroll', measure, { passive: true });
    window.addEventListener('resize', measure);
    // jsdom has no ResizeObserver (as in TopbarShell).
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure);
    observer?.observe(element);
    // On a page shorter than the window the bar stands under the content and moves when that changes size, without a
    // scroll or a resize.
    if (element.parentElement !== null) observer?.observe(element.parentElement);
    return () => {
      window.removeEventListener('scroll', measure);
      window.removeEventListener('resize', measure);
      observer?.disconnect();
      release();
    };
  }, [shown]);
  return bar;
}
