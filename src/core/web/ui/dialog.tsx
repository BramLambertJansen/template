import { X } from 'lucide-react';
import { useEffect, useId, useRef, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { Button } from './button.tsx';
import { cn } from './cn.ts';
import { keepFieldFocus } from './keep-field-focus.ts';
import { useUiTexts } from './ui-language.tsx';

// Dialog on the native <dialog> (showModal): modal, focus trapped, Esc cancels, focus back to the opener.
// No Radix Dialog: it locks scrolling with an inline <style>, which the CSP (style-src 'self') blocks
// (framework §6); here CSS does that (body:has(dialog[open]) in styles/index.css).
//
// Variants: 'modal' (centred, for forms and confirmations), 'sheet' (slides in from the left over the screen, at full
// height; for navigation on narrow screens) and 'sheet-bottom' (slides in from below, over the full width, as high as
// its content). A click on the dimmed strip beside a sheet closes it.

interface DialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly title: string;
  readonly description?: string;
  readonly closeLabel?: string;
  readonly variant?: 'modal' | 'sheet' | 'sheet-bottom';
  readonly children: ReactNode;
  readonly footer?: ReactNode;
  // false: Esc, the close button and the backdrop do nothing (e.g. while a confirmed action runs). If the browser
  // closes it anyway (Chrome: a second Esc without a click in between), it reopens at once, so state and screen stay in
  // sync.
  readonly dismissible?: boolean;
  // 'alertdialog' for a confirmation before an irreversible action (ConfirmDialog, WAI-ARIA).
  readonly role?: 'dialog' | 'alertdialog';
  // Modal only. The close button comes last in the tab order, after the footer (it stays at the top), and Tab goes round
  // inside: a native modal lets Tab leave to the browser. For a dialog whose footer holds the answer.
  readonly closeLast?: boolean;
}

// Opening and closing via CSS transitions; with prefers-reduced-motion they are off (0 s, styles/index.css).
const SHEET =
  'bg-sidebar text-sidebar-foreground transition-dialog-sheet transition-discrete duration-normal ease-out ' +
  'backdrop:transition-dialog-backdrop backdrop:transition-discrete backdrop:duration-normal ' +
  'backdrop:opacity-0 open:backdrop:opacity-100 starting:open:backdrop:opacity-0 ';

const variantClasses = {
  modal: 'm-auto w-dialog-modal max-w-dialog rounded-dialog border-dialog bg-popover text-popover-foreground',
  sheet:
    SHEET +
    'my-0 ms-0 me-auto h-dvh max-h-none w-72 max-w-dialog-sheet border-e ' +
    '-translate-x-full open:translate-x-0 starting:open:-translate-x-full',
  // A column only while open: a closed dialog stays hidden.
  'sheet-bottom':
    SHEET +
    'mx-0 mt-auto mb-0 max-h-sheet-bottom w-full max-w-none overflow-hidden rounded-t-dialog border-t open:flex open:flex-col ' +
    'translate-y-full open:translate-y-0 starting:open:translate-y-full',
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

// Tab from the last control goes to the first and back: without this a native modal can stop on the page or in the
// browser itself.
function goRound(dialog: HTMLDialogElement, event: KeyboardEvent) {
  const controls = [
    ...dialog.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]'),
  ].filter(
    (element) =>
      !element.matches(':disabled, [type="hidden"], [tabindex="-1"]') && element.closest('[hidden], [inert]') === null,
  );
  const [first] = controls;
  const last = controls.at(-1);
  const edge = event.shiftKey ? first : last;
  // Focus on the dialog itself (a click on its text) counts as the edge too.
  if (document.activeElement !== edge && document.activeElement !== dialog) return;
  event.preventDefault();
  (event.shiftKey ? last : first)?.focus();
}

function keyDownHandler(dismissible: boolean, closeLast: boolean) {
  return (event: ReactKeyboardEvent<HTMLDialogElement>) => {
    // From an option the key closes the open list of a Select, and only that.
    if (!dismissible && event.key === 'Escape' && !(event.target instanceof HTMLOptionElement)) event.preventDefault();
    if (closeLast && event.key === 'Tab') goRound(event.currentTarget, event.nativeEvent);
  };
}

// The two helpers below are pieces of Dialog, not components of their own: lower case, so the catalogue does not list them.
interface CloseButtonProps {
  readonly label: string;
  readonly disabled: boolean;
  readonly onClose: () => void;
  readonly className?: string | undefined;
}

function closeButton({ label, disabled, onClose, className }: CloseButtonProps) {
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={label}
      disabled={disabled}
      onPointerDown={keepFieldFocus}
      onClick={onClose}
      className={className}
    >
      <X aria-hidden="true" />
    </Button>
  );
}

interface HeaderProps {
  readonly id: string;
  readonly title: string;
  readonly description: string | undefined;
  readonly sheet: boolean;
  // Keeps the text clear of the close button, which is then outside this row.
  readonly closeLast: boolean;
  readonly children: ReactNode;
}

function header({ id, title, description, sheet, closeLast, children }: HeaderProps) {
  return (
    <div className={cn('flex items-start justify-between gap-4', sheet && 'items-center border-b px-4 py-2')}>
      <div className={cn('flex flex-col gap-1.5', closeLast && 'pe-12')}>
        <h2 id={`${id}-titel`} className={sheet ? 'text-base font-semibold' : 'text-xl font-semibold tracking-heading'}>
          {title}
        </h2>
        {description === undefined ? null : (
          <p id={`${id}-uitleg`} className="text-sm text-muted-foreground">
            {description}
          </p>
        )}
      </div>
      {children}
    </div>
  );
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

/** @purpose Window on top of the page for a task or details, centred, from the side or below. Also: modal, popup, overlay, drawer, sheet. */
export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  closeLabel,
  variant = 'modal',
  children,
  footer,
  dismissible = true,
  role = 'dialog',
  closeLast = false,
}: DialogProps) {
  const { ref, closing } = useModal(open);
  const id = useId();
  const uiTexts = useUiTexts();
  const sheet = variant !== 'modal';
  const close = (className?: string) =>
    closeButton({
      label: closeLabel ?? uiTexts.close,
      disabled: !dismissible,
      onClose: () => {
        onOpenChange(false);
      },
      className,
    });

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
      onKeyDown={keyDownHandler(dismissible, closeLast)}
      // A click on the backdrop has the <dialog> itself as its target; inside the sheet the target is always a child.
      onClick={(event) => {
        if (dismissible && sheet && event.target === event.currentTarget) onOpenChange(false);
      }}
      className={cn('p-0 shadow-dialog', variantClasses[variant])}
    >
      {/* A modal starts empty every time (forms); a sheet stays mounted, so it can also slide closed. */}
      {open || sheet ? (
        <div
          className={
            sheet ? cn('flex min-h-0 flex-col', variant === 'sheet' && 'h-full') : 'flex flex-col gap-4 px-7 py-6'
          }
        >
          {header({ id, title, description, sheet, closeLast, children: closeLast ? null : close() })}
          <div className={sheet ? 'min-h-0 flex-1 overflow-y-auto' : 'contents'}>{children}</div>
          {footer === undefined ? null : (
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">{footer}</div>
          )}
          {closeLast ? close('absolute end-7 top-6') : null}
        </div>
      ) : null}
    </dialog>
  );
}
