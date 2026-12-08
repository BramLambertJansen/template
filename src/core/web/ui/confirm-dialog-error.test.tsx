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
const texts = { INTERNAL_ERROR: 'Er ging iets mis.', CONFLICT: 'Dat kan nu niet.' };

function dialog(props: { open: boolean; error?: unknown; errorMessage?: (error: unknown) => string | undefined }) {
  return (
    <ErrorTextsProvider texts={texts}>
      <ConfirmDialog
        onOpenChange={() => undefined}
        title="Bestand verwijderen?"
        description="Uitleg."
        confirmLabel="Verwijderen"
        onConfirm={() => undefined}
        {...props}
      />
    </ErrorTextsProvider>
  );
}

test('web-kit-correctheid/AC-3: een fout staat in de dialoog, met de tekst bij de code en de foutreferentie', () => {
  render(dialog({ open: true, error: new ApiError('INTERNAL_ERROR', 500, REQUEST_ID) }));

  const box = screen.getByRole('alertdialog', { name: 'Bestand verwijderen?' });
  expect(within(box).getByText('Er ging iets mis.').getAttribute('role')).toBe('alert');
  expect(within(box).getByText(REQUEST_ID)).toBeTruthy();
});

test('web-kit-correctheid/AC-3: zonder fout (null) geen melding', () => {
  render(dialog({ open: true, error: null }));

  expect(within(screen.getByRole('alertdialog')).queryByRole('alert')).toBeNull();
});

test('web-kit-correctheid/AC-4: na sluiten en opnieuw openen is de oude fout weg; een nieuwe fout verschijnt weer', () => {
  const stale = new ApiError('CONFLICT', 409);
  const { rerender } = render(dialog({ open: true, error: stale }));
  expect(screen.getByRole('alert').textContent).toBe('Dat kan nu niet.');

  // The parent closes (Annuleren or Esc) without resetting the mutation, and then opens it again (a different file).
  rerender(dialog({ open: false, error: stale }));
  rerender(dialog({ open: true, error: stale }));
  expect(within(screen.getByRole('alertdialog')).queryByRole('alert')).toBeNull();

  rerender(dialog({ open: true, error: new ApiError('CONFLICT', 409) }));
  expect(screen.getByRole('alert').textContent).toBe('Dat kan nu niet.');
});

test('web-kit-correctheid/AC-5: errorMessage geeft een eigen tekst voor een verwachte fout, anders de tekst bij de code', () => {
  const errorMessage = (error: unknown) =>
    error instanceof ApiError && error.code === 'CONFLICT' ? 'Dit account is al actief.' : undefined;
  const { rerender } = render(dialog({ open: true, error: new ApiError('CONFLICT', 409), errorMessage }));
  expect(screen.getByRole('alert').textContent).toBe('Dit account is al actief.');

  rerender(dialog({ open: true, error: new ApiError('INTERNAL_ERROR', 500), errorMessage }));
  expect(screen.getByRole('alert').textContent).toBe('Er ging iets mis.');
});

test('web-kit-correctheid/AC-4: ook als de foutbron bij sluiten wisselt (blokkeren of deactiveren), blijft de oude fout weg', () => {
  // AccountStatusDialog: open for "blokkeren" with error E1; on closing, action becomes null and the source is
  // "deactiveren" (no error); "blokkeren" again gives E1 again, because nobody resets the mutation.
  const blocked = new ApiError('CONFLICT', 409);
  const { rerender } = render(dialog({ open: true, error: blocked }));
  expect(screen.getByRole('alert').textContent).toBe('Dat kan nu niet.');

  rerender(dialog({ open: false, error: null }));
  rerender(dialog({ open: true, error: null }));
  rerender(dialog({ open: false, error: null }));
  rerender(dialog({ open: true, error: blocked }));
  expect(within(screen.getByRole('alertdialog')).queryByRole('alert')).toBeNull();
});
