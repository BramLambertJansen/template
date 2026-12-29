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
      description="Ada kan niet meer inloggen; alle sessies worden beëindigd."
      confirmLabel="Blokkeren"
      onConfirm={onConfirm}
      {...props}
    />,
  );
  return { onConfirm, onOpenChange };
}

test('opent met de focus op Annuleren, niet op de actie', () => {
  renderConfirm();
  expect(document.activeElement).toBe(screen.getByRole('button', { name: uiTexts.cancel }));
  expect(screen.getByRole('alertdialog', { name: accountTexts.accounts.blockDialog.title('Account') })).toBeTruthy();
});

test('Annuleren sluit zonder de actie; de actieknop roept onConfirm aan', () => {
  const { onConfirm, onOpenChange } = renderConfirm();
  fireEvent.click(screen.getByRole('button', { name: uiTexts.cancel }));
  expect(onOpenChange).toHaveBeenCalledWith(false);
  expect(onConfirm).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Blokkeren' }));
  expect(onConfirm).toHaveBeenCalledTimes(1);
});

test('destructief is standaard rood; destructive={false} is primair', () => {
  renderConfirm();
  expect(screen.getByRole('button', { name: 'Blokkeren' }).className).toContain('bg-destructive');
  cleanup();
  renderConfirm({ destructive: false });
  expect(screen.getByRole('button', { name: 'Blokkeren' }).className).toContain('bg-primary');
});

test('tijdens busy: knoppen uit, "Bezig…", en Esc sluit niet', () => {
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

test('een dubbele klik bevestigt één keer; na busy → klaar met fout kan het opnieuw', () => {
  const onConfirm = vi.fn();
  const props = {
    open: true,
    onOpenChange: () => undefined,
    title: accountTexts.accounts.blockDialog.title('Account'),
    description: 'Uitleg.',
    confirmLabel: 'Blokkeren',
    onConfirm,
  };
  const { rerender } = render(<ConfirmDialog {...props} />);
  fireEvent.click(screen.getByRole('button', { name: 'Blokkeren' }));
  fireEvent.click(screen.getByRole('button', { name: 'Blokkeren' }));
  expect(onConfirm).toHaveBeenCalledTimes(1);
  rerender(<ConfirmDialog {...props} busy />);
  rerender(<ConfirmDialog {...props} busy={false} />);
  fireEvent.click(screen.getByRole('button', { name: 'Blokkeren' }));
  expect(onConfirm).toHaveBeenCalledTimes(2);
});

test('sluit de browser hem tijdens busy toch, dan gaat hij meteen weer open', () => {
  const { onOpenChange } = renderConfirm({ busy: true });
  const dialog = screen.getByRole('alertdialog');
  dialog.removeAttribute('open');
  dialog.dispatchEvent(new Event('close'));
  expect(dialog.hasAttribute('open')).toBe(true);
  expect(onOpenChange).not.toHaveBeenCalled();
});

test('zonder busy (of een fout vóór busy): na een halve seconde kan bevestigen weer', () => {
  vi.useFakeTimers({ toFake: ['setTimeout'] });
  try {
    const { onConfirm } = renderConfirm();
    fireEvent.click(screen.getByRole('button', { name: 'Blokkeren' }));
    fireEvent.click(screen.getByRole('button', { name: 'Blokkeren' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(500);
    fireEvent.click(screen.getByRole('button', { name: 'Blokkeren' }));
    expect(onConfirm).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});
