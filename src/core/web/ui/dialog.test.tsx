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
test('on opening the focus is on the first field', () => {
  render(
    <Dialog open onOpenChange={() => undefined} title="Invite">
      <Input aria-label="Name" />
      <Input aria-label="Email" />
    </Dialog>,
  );

  expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Name' }));
});

// Sheet (navigation on narrow screens): a click on the dimmed strip (target: the <dialog> itself) closes it, a click
// inside does not.
test('sheet: a click beside the panel closes, a click inside does not', () => {
  const onOpenChange = vi.fn();
  render(
    <Dialog open onOpenChange={onOpenChange} title="Page menu" variant="sheet">
      <p>Content</p>
    </Dialog>,
  );

  fireEvent.click(screen.getByText('Content'));
  expect(onOpenChange).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('dialog', { name: 'Page menu' }));
  expect(onOpenChange).toHaveBeenCalledWith(false);
});
