import { uiTexts } from '../copy/ui.ts';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { CopyButton } from './copy-button.tsx';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function clipboard(writeText: (value: string) => Promise<void>) {
  vi.stubGlobal('navigator', { clipboard: { writeText } });
}

test('copies only after activation, blocks double actions and reports success only after completion', async () => {
  let finish: () => void = () => undefined;
  const pending = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const write = vi.fn(() => pending);
  clipboard(write);
  render(<CopyButton value={'exactly\nthis text'} />);
  expect(write).not.toHaveBeenCalled();
  const button = screen.getByRole('button', { name: uiTexts.copy });
  button.focus();
  fireEvent.click(button);
  fireEvent.click(button);
  expect(write).toHaveBeenCalledExactlyOnceWith('exactly\nthis text');
  expect(button.getAttribute('aria-busy')).toBe('true');
  expect(screen.getByRole('status').textContent).toBe('');
  await act(async () => {
    finish();
    await pending;
  });
  expect(screen.getByRole('status').textContent).toBe(uiTexts.copied);
  expect(document.activeElement).toBe(button);
  expect(button.getAttribute('type')).toBe('button');
});

test('a refused clipboard gives an error and can try again', async () => {
  const write = vi.fn().mockRejectedValueOnce(new Error('denied')).mockResolvedValue(undefined);
  clipboard(write);
  render(<CopyButton value="text" />);
  fireEvent.click(screen.getByRole('button'));
  await screen.findByText(uiTexts.copyFailed);
  expect(screen.getByRole('status').textContent).toBe('');
  fireEvent.click(screen.getByRole('button'));
  await screen.findByText(uiTexts.copied);
  expect(screen.getByRole('alert').textContent).toBe('');
});

test('a missing Clipboard API reports an error; disabled does nothing', async () => {
  vi.stubGlobal('navigator', {});
  const view = render(<CopyButton value="text" disabled />);
  fireEvent.click(screen.getByRole('button'));
  expect(screen.getByRole('alert').textContent).toBe('');
  view.rerender(<CopyButton value="text" />);
  fireEvent.click(screen.getByRole('button'));
  await screen.findByText(uiTexts.copyFailed);
});

test('an old completed copy shows no success for a value that has changed since', async () => {
  let finish: () => void = () => undefined;
  const pending = new Promise<void>((resolve) => {
    finish = resolve;
  });
  clipboard(() => pending);
  const view = render(<CopyButton value="old" />);
  fireEvent.click(screen.getByRole('button'));
  view.rerender(<CopyButton value="new" />);
  await act(async () => {
    finish();
    await pending;
  });
  expect(screen.getByRole('status').textContent).toBe('');
});
