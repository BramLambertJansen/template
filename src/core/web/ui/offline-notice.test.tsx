import { uiTexts } from '../copy/ui.ts';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { OfflineNotice } from './offline-notice.tsx';

// Offline notice (spec offline-en-print): simulated navigator.onLine and window events, fake timers.
const OFFLINE = uiTexts.offline;
const BACK_ONLINE = uiTexts.backOnline;

let online = true;

beforeEach(() => {
  online = true;
  vi.useFakeTimers();
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function goOffline() {
  online = false;
  act(() => {
    window.dispatchEvent(new Event('offline'));
  });
}

function goOnline() {
  online = true;
  act(() => {
    window.dispatchEvent(new Event('online'));
  });
}

function advance(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

test('offline-en-print/AC-1: online on mount renders nothing', () => {
  const { container } = render(<OfflineNotice />);
  expect(screen.queryByRole('status')).toBeNull();
  expect(container.textContent).toBe('');
  expect(screen.queryByText(OFFLINE)).toBeNull();
  expect(screen.queryByText(BACK_ONLINE)).toBeNull();
});

test('offline-en-print/AC-2: an offline event shows one status with the offline text and leaves the focus where it is', () => {
  render(
    <>
      <input aria-label="field" />
      <OfflineNotice />
    </>,
  );
  const field = screen.getByLabelText('field');
  field.focus();
  goOffline();
  const statuses = screen.getAllByRole('status');
  expect(statuses).toHaveLength(1);
  expect(statuses[0]?.textContent).toBe(OFFLINE);
  expect(document.activeElement).toBe(field);
});

test('offline-en-print/AC-3: offline on mount shows the offline text directly, without "Back online."', () => {
  online = false;
  render(<OfflineNotice />);
  expect(screen.getByRole('status').textContent).toBe(OFFLINE);
  expect(screen.queryByText(BACK_ONLINE)).toBeNull();
});

test('offline-en-print/AC-4: after recovery "Back online." is there for exactly 5000 ms in the same kind of element', () => {
  online = false;
  render(<OfflineNotice />);
  const offlineElement = screen.getByRole('status');
  goOnline();
  const restored = screen.getByRole('status');
  expect(restored.textContent).toBe(BACK_ONLINE);
  expect(restored.tagName).toBe(offlineElement.tagName);
  expect(screen.queryByText(OFFLINE)).toBeNull();
  advance(4999);
  expect(screen.getByRole('status').textContent).toBe(BACK_ONLINE);
  advance(1);
  expect(screen.queryByRole('status')).toBeNull();
});

test('offline-en-print/AC-5: an online event without a preceding offline state shows nothing, also twice', () => {
  render(<OfflineNotice />);
  goOnline();
  goOnline();
  expect(screen.queryByRole('status')).toBeNull();
  expect(screen.queryByText(BACK_ONLINE)).toBeNull();
});

test('offline-en-print/AC-6: offline during "Back online." stays; a new recovery starts 5000 ms again', () => {
  online = false;
  render(<OfflineNotice />);
  goOnline();
  advance(3000);
  goOffline();
  expect(screen.getByRole('status').textContent).toBe(OFFLINE);
  advance(5000);
  expect(screen.getByRole('status').textContent).toBe(OFFLINE);

  goOnline();
  advance(4999);
  expect(screen.getByRole('status').textContent).toBe(BACK_ONLINE);
  advance(1);
  expect(screen.queryByRole('status')).toBeNull();
});

test('offline-en-print/AC-7: two offline events give one element with the text once', () => {
  const { container } = render(<OfflineNotice />);
  goOffline();
  goOffline();
  expect(screen.getAllByRole('status')).toHaveLength(1);
  expect(container.textContent).toBe(OFFLINE);
});

test('offline-en-print/AC-8: after unmount the listeners are gone, no timer runs and events give no warning', () => {
  const add = vi.spyOn(window, 'addEventListener');
  const remove = vi.spyOn(window, 'removeEventListener');
  const consoleError = vi.spyOn(console, 'error');
  online = false;
  const { unmount } = render(<OfflineNotice />);
  goOnline();
  expect(vi.getTimerCount()).toBeGreaterThan(0);

  unmount();
  for (const type of ['online', 'offline']) {
    const handlers = add.mock.calls.filter(([name]) => name === type).map(([, handler]) => handler);
    expect(handlers.length).toBeGreaterThan(0);
    for (const handler of handlers) {
      expect(remove.mock.calls.some(([name, removed]) => name === type && removed === handler)).toBe(true);
    }
  }
  expect(vi.getTimerCount()).toBe(0);

  goOffline();
  goOnline();
  advance(5000);
  expect(consoleError).not.toHaveBeenCalled();
});

test('offline-en-print/AC-9: no button, link or tabindex; classes per state equal to Notice, both print:hidden', () => {
  online = false;
  const { container } = render(<OfflineNotice />);
  expect(container.querySelector('button, a, [tabindex]')).toBeNull();
  const offlineClasses = [...screen.getByRole('status').classList];
  expect(offlineClasses).toEqual(expect.arrayContaining(['border-warning', 'text-warning', 'print:hidden']));

  goOnline();
  expect(container.querySelector('button, a, [tabindex]')).toBeNull();
  const restoredClasses = [...screen.getByRole('status').classList];
  expect(restoredClasses).toEqual(expect.arrayContaining(['border-success', 'text-success', 'print:hidden']));
});
