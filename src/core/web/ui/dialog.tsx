import { X } from 'lucide-react';
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { uiTexts } from '../copy/ui.ts';
import { Button } from './button.tsx';
import { cn } from './cn.ts';

// Dialog on the native <dialog> (showModal): modal, focus trapped, Esc cancels, focus back to the opener.
// No Radix Dialog: it locks scrolling with an inline <style>, which the CSP (style-src 'self') blocks
// (framework §6); here CSS does that (body:has(dialog[open]) in styles/index.css).
//
// Variants: 'modal' (centred, for forms and confirmations) and 'sheet' (slides in from the left over the screen, at
// full height; for navigation on narrow screens). A click on the dimmed strip next to the sheet closes it.

interface DialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly title: string;
  readonly description?: string;
  readonly closeLabel?: string;
  readonly variant?: 'modal' | 'sheet';
  readonly children: ReactNode;
  readonly footer?: ReactNode;
  // false: Esc, the close button and the backdrop do nothing (e.g. while a confirmed action runs). If the browser
  // closes it anyway (Chrome: a second Esc without a click in between), it reopens at once, so state and screen stay in
  // sync.
  readonly dismissible?: boolean;
  // 'alertdialog' for a confirmation before an irreversible action (ConfirmDialog, WAI-ARIA).
  readonly role?: 'dialog' | 'alertdialog';
}

// Opening and closing via CSS transitions; with prefers-reduced-motion they are off (0 s, styles/index.css).
const variantClasses = {
  modal: 'm-auto w-dialog-modal max-w-dialog rounded-dialog border bg-popover text-popover-foreground',
  sheet:
    'my-0 ms-0 me-auto h-dvh max-h-none w-72 max-w-dialog-sheet border-e bg-sidebar text-sidebar-foreground ' +
    'transition-dialog-sheet transition-discrete duration-normal ease-out ' +
    '-translate-x-full open:translate-x-0 starting:open:-translate-x-full ' +
    'backdrop:transition-dialog-backdrop backdrop:transition-discrete backdrop:duration-normal ' +
    'backdrop:opacity-0 open:backdrop:opacity-100 starting:open:backdrop:opacity-0',
} as const;

function focusTarget(dialog: HTMLDialogElement, selector: string): HTMLElement | undefined {
  return [...dialog.querySelectorAll<HTMLElement>(selector)].find(
    (element) => !element.matches(':disabled, [type="hidden"]') && element.closest('[hidden], [inert]') === null,
  );
}

// Open with the focus on a usable element with data-autofocus (ConfirmDialog: "Annuleren"), otherwise on the first
// field (spec accountbeheer). React's autoFocus fires before showModal, while the dialog is still closed, and without a
// field showModal picks by itself (the close button).
function openModal(dialog: HTMLDialogElement) {
  dialog.showModal();
  (focusTarget(dialog, '[data-autofocus]') ?? focusTarget(dialog, 'input, select, textarea'))?.focus();
}

function useModal(open: boolean) {
  const ref = useRef<HTMLDialogElement>(null);
  // true while we close it ourselves (open became false); otherwise the close event came from the browser (Esc).
  const closing = useRef(false);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog === null) return;
    if (open && !dialog.open) openModal(dialog);
    if (!open && dialog.open) {
      closing.current = true;
      dialog.close();
    }
  }, [open]);
  return { ref, closing };
}

export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  closeLabel = uiTexts.close,
  variant = 'modal',
  children,
  footer,
  dismissible = true,
  role = 'dialog',
}: DialogProps) {
  const { ref, closing } = useModal(open);
  const id = useId();
  const sheet = variant === 'sheet';

  return (
    <dialog
      ref={ref}
      role={role === 'alertdialog' ? role : undefined}
      aria-labelledby={`${id}-titel`}
      aria-describedby={description === undefined ? undefined : `${id}-uitleg`}
      onClose={(event) => {
        const requested = closing.current;
        closing.current = false;
        if (!requested && !dismissible) {
          openModal(event.currentTarget);
          return;
        }
        onOpenChange(false);
      }}
      onCancel={(event) => {
        if (!dismissible) event.preventDefault();
      }}
      // A cancelled keydown is no close request (HTML spec); that way a repeated Esc in Chrome also keeps it open.
      onKeyDown={(event) => {
        if (!dismissible && event.key === 'Escape') event.preventDefault();
      }}
      // A click on the backdrop has the <dialog> itself as its target; inside the sheet the target is always a child.
      onClick={(event) => {
        if (dismissible && sheet && event.target === event.currentTarget) onOpenChange(false);
      }}
      className={cn('p-0 shadow-dialog', variantClasses[variant])}
    >
      {/* A modal starts empty every time (forms); a sheet stays mounted, so it can also slide closed. */}
      {open || sheet ? (
        <div className={sheet ? 'flex h-full flex-col' : 'flex flex-col gap-4 p-6'}>
          <div className={cn('flex items-start justify-between gap-4', sheet && 'items-center border-b px-4 py-2')}>
            <div className="flex flex-col gap-1.5">
              <h2
                id={`${id}-titel`}
                className={sheet ? 'text-base font-semibold' : 'text-lg leading-none font-semibold'}
              >
                {title}
              </h2>
              {description === undefined ? null : (
                <p id={`${id}-uitleg`} className="text-sm text-muted-foreground">
                  {description}
                </p>
              )}
            </div>
            <Button
              variant="ghost"
              size="icon"
              aria-label={closeLabel}
              disabled={!dismissible}
              onClick={() => {
                onOpenChange(false);
              }}
            >
              <X aria-hidden="true" />
            </Button>
          </div>
          <div className={sheet ? 'min-h-0 flex-1 overflow-y-auto' : 'contents'}>{children}</div>
          {footer === undefined ? null : (
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">{footer}</div>
          )}
        </div>
      ) : null}
    </dialog>
  );
}
