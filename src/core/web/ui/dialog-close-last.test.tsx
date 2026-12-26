import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest';
import { uiTexts } from '../copy/ui.ts';
import { Button } from './button.tsx';
import { Dialog } from './dialog.tsx';

// Dialog with closeLast (spec idle-sign-out): the close button last in the order, and Tab goes round inside.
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

function renderDialog(closeLast: boolean) {
  render(
    <Dialog
      open
      onOpenChange={() => undefined}
      title="Titel"
      closeLast={closeLast}
      footer={
        <>
          <Button data-autofocus="">Eerste</Button>
          <Button>Tweede</Button>
        </>
      }
    >
      {null}
    </Dialog>,
  );
}

const button = (name: string) => screen.getByRole('button', { name });
const names = () => screen.getAllByRole('button').map((each) => each.getAttribute('aria-label') ?? each.textContent);
// True when the dialog leaves Tab to the browser.
const tab = (shiftKey = false) => fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Tab', shiftKey });

describe('Dialog with closeLast', () => {
  test('idle-sign-out/AC-36: the close button comes after the footer', () => {
    renderDialog(true);

    expect(names()).toStrictEqual(['Eerste', 'Tweede', uiTexts.close]);
    expect(document.activeElement).toBe(button('Eerste'));
  });

  test('idle-sign-out/AC-36: Tab goes from the last control to the first and back, and from the dialog inside', () => {
    renderDialog(true);
    button(uiTexts.close).focus();

    expect(tab()).toBe(false);
    expect(document.activeElement).toBe(button('Eerste'));
    expect(tab(true)).toBe(false);
    expect(document.activeElement).toBe(button(uiTexts.close));
    // In between, the browser moves the focus itself.
    button('Tweede').focus();
    expect(tab()).toBe(true);
    const dialog = screen.getByRole('dialog');
    dialog.tabIndex = -1;
    dialog.focus();
    expect(tab()).toBe(false);
    expect(document.activeElement).toBe(button('Eerste'));
  });

  test('without closeLast the close button stays first and Tab is left to the browser', () => {
    renderDialog(false);

    expect(names()).toStrictEqual([uiTexts.close, 'Eerste', 'Tweede']);
    button('Tweede').focus();
    expect(tab()).toBe(true);
  });
});
