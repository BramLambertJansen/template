import { uiTexts } from '../copy/ui.ts';
import { accountTexts } from '../copy/account.ts';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, expect, test, vi } from 'vitest';
import { ConfirmDialog } from './confirm-dialog.tsx';

// Confirm before an irreversible action. jsdom does not know showModal; the stub only opens.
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
afterEach(() => {
  cleanup();
});

function renderConfirm(props: { busy?: boolean; destructive?: boolean } = {}) {
  const onConfirm = vi.fn();
  const onOpenChange = vi.fn();
  render(
    <ConfirmDialog
      open
      onOpenChange={onOpenChange}
      title={accountTexts.accounts.blockDialog.title('Account')}
      description="Ada can no longer sign in; all sessions are ended."
      confirmLabel="Block"
      onConfirm={onConfirm}
      {...props}
    />,
  );
  return { onConfirm, onOpenChange };
}

test('opens with the focus on Cancel, not on the action', () => {
  renderConfirm();
  expect(document.activeElement).toBe(screen.getByRole('button', { name: uiTexts.cancel }));
  expect(screen.getByRole('alertdialog', { name: accountTexts.accounts.blockDialog.title('Account') })).toBeTruthy();
});

test('Cancel closes without the action; the action button calls onConfirm', () => {
  const { onConfirm, onOpenChange } = renderConfirm();
  fireEvent.click(screen.getByRole('button', { name: uiTexts.cancel }));
  expect(onOpenChange).toHaveBeenCalledWith(false);
  expect(onConfirm).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Block' }));
  expect(onConfirm).toHaveBeenCalledTimes(1);
});

test('destructive is red by default; destructive={false} is primary', () => {
  renderConfirm();
  expect(screen.getByRole('button', { name: 'Block' }).className).toContain('bg-destructive');
  cleanup();
  renderConfirm({ destructive: false });
  expect(screen.getByRole('button', { name: 'Block' }).className).toContain('bg-primary');
});

test('during busy: buttons off, "Working…", and Esc does not close', () => {
  const { onConfirm, onOpenChange } = renderConfirm({ busy: true });
  const confirm = screen.getByRole('button', { name: uiTexts.busy });
  // aria-disabled instead of disabled: the focus stays on the button.
  expect(confirm.getAttribute('aria-disabled')).toBe('true');
  expect(screen.getByRole('button', { name: uiTexts.cancel }).hasAttribute('disabled')).toBe(true);
  expect(screen.getByRole('button', { name: uiTexts.close }).hasAttribute('disabled')).toBe(true);
  const cancel = new Event('cancel', { cancelable: true });
  screen.getByRole('alertdialog').dispatchEvent(cancel);
  const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
  screen.getByRole('alertdialog').dispatchEvent(escape);
  expect(escape.defaultPrevented).toBe(true);
  expect(cancel.defaultPrevented).toBe(true);
  fireEvent.click(confirm);
  expect(onConfirm).not.toHaveBeenCalled();
  expect(onOpenChange).not.toHaveBeenCalled();
});

test('a double click confirms once; after busy → done with an error it is possible again', () => {
  const onConfirm = vi.fn();
  const props = {
    open: true,
    onOpenChange: () => undefined,
    title: accountTexts.accounts.blockDialog.title('Account'),
    description: 'Explanation.',
    confirmLabel: 'Block',
    onConfirm,
  };
  const { rerender } = render(<ConfirmDialog {...props} />);
  fireEvent.click(screen.getByRole('button', { name: 'Block' }));
  fireEvent.click(screen.getByRole('button', { name: 'Block' }));
  expect(onConfirm).toHaveBeenCalledTimes(1);
  rerender(<ConfirmDialog {...props} busy />);
  rerender(<ConfirmDialog {...props} busy={false} />);
  fireEvent.click(screen.getByRole('button', { name: 'Block' }));
  expect(onConfirm).toHaveBeenCalledTimes(2);
});

test('if the browser closes it during busy anyway, it opens again right away', () => {
  const { onOpenChange } = renderConfirm({ busy: true });
  const dialog = screen.getByRole('alertdialog');
  dialog.removeAttribute('open');
  dialog.dispatchEvent(new Event('close'));
  expect(dialog.hasAttribute('open')).toBe(true);
  expect(onOpenChange).not.toHaveBeenCalled();
});

test('without busy (or an error before busy): after half a second confirming is possible again', () => {
  vi.useFakeTimers({ toFake: ['setTimeout'] });
  try {
    const { onConfirm } = renderConfirm();
    fireEvent.click(screen.getByRole('button', { name: 'Block' }));
    fireEvent.click(screen.getByRole('button', { name: 'Block' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(500);
    fireEvent.click(screen.getByRole('button', { name: 'Block' }));
    expect(onConfirm).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});
