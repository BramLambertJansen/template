import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, expect, test } from 'vitest';
import { Dialog } from './dialog.tsx';
import { Select } from './select.tsx';

// jsdom does not know showModal; the stub only opens the dialog.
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
afterEach(cleanup);

test('field-as-one/AC-36: a dialog that cannot be dismissed lets Escape pass from an option, and stops it elsewhere', () => {
  render(
    <Dialog open onOpenChange={() => undefined} title="Invite" dismissible={false}>
      <Select aria-label="Role" options={[{ value: 'user', label: 'User' }]} />
    </Dialog>,
  );
  // fireEvent answers false when the default action was prevented.
  const passes = (element: HTMLElement) => fireEvent.keyDown(element, { key: 'Escape' });

  expect(passes(screen.getByRole('combobox', { name: 'Role' }))).toBe(false);
  expect(passes(screen.getByRole('dialog', { name: 'Invite' }))).toBe(false);
  expect(passes(screen.getByRole('option', { name: 'User' }))).toBe(true);
});
