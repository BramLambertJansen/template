import { cleanup, render, screen } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, expect, test } from 'vitest';
import { Button } from './button.tsx';
import { Dialog } from './dialog.tsx';
import { Input } from './input.tsx';

// Only simulate opening; the choice of the focus target happens in Dialog. Native modality also runs in the browser CI.
const original = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal');
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
});
afterEach(cleanup);
afterAll(() => {
  if (original === undefined) Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
  else Object.defineProperty(HTMLDialogElement.prototype, 'showModal', original);
});

test.each([
  <Input key="disabled" disabled aria-label="Skip this" />,
  <Input key="hidden-input" type="hidden" />,
  <fieldset key="disabled-fieldset" disabled>
    <Input aria-label="Skip this" />
  </fieldset>,
  <div key="hidden" hidden>
    <Input aria-label="Skip this" />
  </div>,
  <div key="inert" inert>
    <Input aria-label="Skip this" />
  </div>,
  <Button key="disabled-autofocus" data-autofocus="" disabled>
    Overslaan
  </Button>,
  <Button key="hidden-autofocus" data-autofocus="" hidden>
    Overslaan
  </Button>,
])('opens on the first usable field, past candidate %#', (blocked) => {
  render(
    <Dialog open onOpenChange={() => undefined} title="Edit">
      {blocked}
      <Input aria-label="Name" />
    </Dialog>,
  );

  expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Name' }));
});

test('a usable autofocus target after a blocked target takes precedence over the first field', () => {
  render(
    <Dialog open onOpenChange={() => undefined} title="Please confirm">
      <Button data-autofocus="" disabled>
        Overslaan
      </Button>
      <Input aria-label="Name" />
      <Button data-autofocus="">Cancel</Button>
    </Dialog>,
  );

  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }));
});
