import { cva } from 'class-variance-authority';
import type { ReactNode, Ref } from 'react';

// Notice on the page: status (e.g. "Uitnodiging verstuurd naar …"), success, warning or error. role follows the kind:
// only an error interrupts the screen reader (alert); the rest is a polite status. OfflineNotice shares the recipe.
// `focusRef`: the notice is then programmatically focusable (tabIndex -1, not in the focus order), so a screen can move
// the focus to the notice after an action whose target disappears (spec privacy, part C: the status line after
// deleting).
export const noticeVariants = cva('rounded-notice border-notice px-3 py-2 text-sm', {
  variants: {
    tone: {
      info: 'border-border bg-muted text-foreground',
      error: 'border-destructive bg-background font-medium text-destructive',
      success: 'border-success bg-background font-medium text-success',
      warning: 'border-warning bg-background font-medium text-warning',
    },
  },
  defaultVariants: { tone: 'info' },
});

/** @purpose Shows a message inline about what went right or wrong. Also: alert, banner, callout, warning, info box. */
export function Notice({
  tone = 'info',
  children,
  focusRef,
}: {
  readonly tone?: 'info' | 'error' | 'success' | 'warning';
  readonly children: ReactNode;
  readonly focusRef?: Ref<HTMLParagraphElement> | undefined;
}) {
  return (
    <p
      ref={focusRef}
      tabIndex={focusRef === undefined ? undefined : -1}
      role={tone === 'error' ? 'alert' : 'status'}
      className={noticeVariants({ tone })}
    >
      {children}
    </p>
  );
}
