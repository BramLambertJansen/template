import { fireEvent, render, screen } from '@testing-library/react';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { Dialog } from './dialog.tsx';
import { Input } from './input.tsx';

// jsdom does not know showModal; the stub only opens the dialog (the e2e tests focus and modality in a real browser).
const original = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal');
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
});
afterAll(() => {
  if (original === undefined) Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
  else Object.defineProperty(HTMLDialogElement.prototype, 'showModal', original);
});

// Spec accountbeheer: a dialog with a form opens with the focus on the first field, not on the close button.
test('bij openen staat de focus op het eerste veld', () => {
  render(
    <Dialog open onOpenChange={() => undefined} title="Uitnodigen">
      <Input aria-label="Naam" />
      <Input aria-label="E-mailadres" />
    </Dialog>,
  );

  expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Naam' }));
});

// Sheet (navigation on narrow screens): a click on the dimmed strip (target: the <dialog> itself) closes it, a click
// inside does not.
test('sheet: een klik naast het paneel sluit, een klik erin niet', () => {
  const onOpenChange = vi.fn();
  render(
    <Dialog open onOpenChange={onOpenChange} title="Hoofdmenu" variant="sheet">
      <p>Inhoud</p>
    </Dialog>,
  );

  fireEvent.click(screen.getByText('Inhoud'));
  expect(onOpenChange).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('dialog', { name: 'Hoofdmenu' }));
  expect(onOpenChange).toHaveBeenCalledWith(false);
});
