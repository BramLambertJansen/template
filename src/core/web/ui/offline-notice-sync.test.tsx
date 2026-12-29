import { uiTexts } from '../copy/ui.ts';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { OfflineNotice } from './offline-notice.tsx';

// A change of navigator.onLine between the first render and attaching the listeners falls before addEventListener;
// the notice therefore reads navigator.onLine again after attaching (review offline-en-print).
const OFFLINE = uiTexts.offline;
const BACK_ONLINE = uiTexts.backOnline;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

test('offline between render and attaching the listeners shows the offline text without an event', () => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValueOnce(true).mockReturnValue(false);
  render(<OfflineNotice />);
  expect(screen.getByRole('status').textContent).toBe(OFFLINE);
});

test('online between render and attaching the listeners counts as recovery', () => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValueOnce(false).mockReturnValue(true);
  render(<OfflineNotice />);
  expect(screen.getByRole('status').textContent).toBe(BACK_ONLINE);
});

test('without a change the online case stays empty', () => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  render(<OfflineNotice />);
  expect(screen.queryByRole('status')).toBeNull();
});
