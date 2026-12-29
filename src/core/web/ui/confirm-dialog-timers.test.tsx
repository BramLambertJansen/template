import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { ConfirmDialog } from './confirm-dialog.tsx';

const originals = new Map(
  ['showModal', 'close'].map((name) => [name, Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, name)]),
);
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
});
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
afterAll(() => {
  for (const [name, original] of originals) {
    if (original === undefined) Reflect.deleteProperty(HTMLDialogElement.prototype, name);
    else Object.defineProperty(HTMLDialogElement.prototype, name, original);
  }
});

function show() {
  const props = {
    open: true,
    onOpenChange: vi.fn(),
    title: 'Confirm?',
    description: 'This action will be carried out.',
    confirmLabel: 'Uitvoeren',
    onConfirm: vi.fn(),
  };
  return { ...render(<ConfirmDialog {...props} />), props };
}

function advance(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}
function confirm() {
  fireEvent.click(screen.getByRole('button', { name: 'Uitvoeren' }));
}

test('the timer of a previous opening does not lift the new double-click protection', () => {
  const { rerender, props } = show();
  confirm();
  advance(100);
  rerender(<ConfirmDialog {...props} open={false} />);
  advance(100);
  rerender(<ConfirmDialog {...props} />);
  confirm();
  advance(300);
  confirm();
  expect(props.onConfirm).toHaveBeenCalledTimes(2);
  advance(200);
  confirm();
  expect(props.onConfirm).toHaveBeenCalledTimes(3);
});

test('trying again after a quick error gets its own full waiting time', () => {
  const { rerender, props } = show();
  confirm();
  advance(100);
  rerender(<ConfirmDialog {...props} busy />);
  advance(100);
  rerender(<ConfirmDialog {...props} busy={false} />);
  confirm();
  advance(300);
  confirm();
  expect(props.onConfirm).toHaveBeenCalledTimes(2);
  advance(200);
  confirm();
  expect(props.onConfirm).toHaveBeenCalledTimes(3);
});

test('removing the dialog cleans up the retry timer', () => {
  const { unmount } = show();
  const baseline = vi.getTimerCount();
  confirm();
  expect(vi.getTimerCount()).toBe(baseline + 1);
  unmount();
  expect(vi.getTimerCount()).toBe(baseline);
});
