import { cleanup, render, screen, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, expect, test } from 'vitest';
import { ApiError } from '../lib/api-client.ts';
import { ConfirmDialog } from './confirm-dialog.tsx';
import { ErrorTextsProvider } from './error-texts.tsx';

// Spec web-kit-correctheid: the dialog shows the error itself (prop error) and leaves it out after closing. jsdom
// does not know showModal and close; the stubs only open and close.
const original = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal');
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
});
afterAll(() => {
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
  if (original === undefined) Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
  else Object.defineProperty(HTMLDialogElement.prototype, 'showModal', original);
});
afterEach(cleanup);

const REQUEST_ID = 'req-123';
const texts = { INTERNAL_ERROR: 'Something went wrong.', CONFLICT: 'That is not possible right now.' };

function dialog(props: { open: boolean; error?: unknown; errorMessage?: (error: unknown) => string | undefined }) {
  return (
    <ErrorTextsProvider texts={texts}>
      <ConfirmDialog
        onOpenChange={() => undefined}
        title="Delete report?"
        description="Explanation."
        confirmLabel="Delete"
        onConfirm={() => undefined}
        {...props}
      />
    </ErrorTextsProvider>
  );
}

test('web-kit-correctheid/AC-3: an error is in the dialog, with the text for the code and the error reference', () => {
  render(dialog({ open: true, error: new ApiError('INTERNAL_ERROR', 500, REQUEST_ID) }));

  const box = screen.getByRole('alertdialog', { name: 'Delete report?' });
  expect(within(box).getByText('Something went wrong.').getAttribute('role')).toBe('alert');
  expect(within(box).getByText(REQUEST_ID)).toBeTruthy();
});

test('web-kit-correctheid/AC-3: without an error (null) no notice', () => {
  render(dialog({ open: true, error: null }));

  expect(within(screen.getByRole('alertdialog')).queryByRole('alert')).toBeNull();
});

test('web-kit-correctheid/AC-4: after closing and reopening the old error is gone; a new error appears again', () => {
  const stale = new ApiError('CONFLICT', 409);
  const { rerender } = render(dialog({ open: true, error: stale }));
  expect(screen.getByRole('alert').textContent).toBe('That is not possible right now.');

  // The parent closes (Annuleren or Esc) without resetting the mutation, and then opens it again (a different file).
  rerender(dialog({ open: false, error: stale }));
  rerender(dialog({ open: true, error: stale }));
  expect(within(screen.getByRole('alertdialog')).queryByRole('alert')).toBeNull();

  rerender(dialog({ open: true, error: new ApiError('CONFLICT', 409) }));
  expect(screen.getByRole('alert').textContent).toBe('That is not possible right now.');
});

test('web-kit-correctheid/AC-5: errorMessage gives its own text for an expected error, otherwise the text for the code', () => {
  const errorMessage = (error: unknown) =>
    error instanceof ApiError && error.code === 'CONFLICT' ? 'This account is already active.' : undefined;
  const { rerender } = render(dialog({ open: true, error: new ApiError('CONFLICT', 409), errorMessage }));
  expect(screen.getByRole('alert').textContent).toBe('This account is already active.');

  rerender(dialog({ open: true, error: new ApiError('INTERNAL_ERROR', 500), errorMessage }));
  expect(screen.getByRole('alert').textContent).toBe('Something went wrong.');
});

test('web-kit-correctheid/AC-4: also when the error source changes on closing (block or deactivate), the old error stays gone', () => {
  // AccountStatusDialog: open for "blokkeren" with error E1; on closing, action becomes null and the source is
  // "deactiveren" (no error); "blokkeren" again gives E1 again, because nobody resets the mutation.
  const blocked = new ApiError('CONFLICT', 409);
  const { rerender } = render(dialog({ open: true, error: blocked }));
  expect(screen.getByRole('alert').textContent).toBe('That is not possible right now.');

  rerender(dialog({ open: false, error: null }));
  rerender(dialog({ open: true, error: null }));
  rerender(dialog({ open: false, error: null }));
  rerender(dialog({ open: true, error: blocked }));
  expect(within(screen.getByRole('alertdialog')).queryByRole('alert')).toBeNull();
});
