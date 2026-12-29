import { uiTexts } from '../copy/ui.ts';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { applyStoredTheme } from '../lib/theme.ts';
import { ThemeToggle } from './theme-toggle.tsx';

// Theme toggle (owner decision 2026-10-10): switches [data-theme] on <html>, remembers the choice in this browser.
afterEach(() => {
  cleanup();
  localStorage.clear();
  delete document.documentElement.dataset['theme'];
  vi.restoreAllMocks();
});

test('clicking turns dark on and off again; the choice is kept', () => {
  render(<ThemeToggle />);
  const toggle = screen.getByRole('button', { name: uiTexts.darkTheme });
  expect(toggle.getAttribute('aria-pressed')).toBe('false');

  fireEvent.click(toggle);
  expect([document.documentElement.dataset['theme'], toggle.getAttribute('aria-pressed')]).toStrictEqual([
    'dark',
    'true',
  ]);
  expect(localStorage.getItem('thema')).toBe('dark');

  fireEvent.click(toggle);
  expect([document.documentElement.dataset['theme'], localStorage.getItem('thema')]).toStrictEqual(['light', 'light']);
});

test('on startup the stored theme comes back; without a choice light', () => {
  applyStoredTheme();
  expect(document.documentElement.dataset['theme']).toBe('light');

  localStorage.setItem('thema', 'dark');
  applyStoredTheme();
  expect(document.documentElement.dataset['theme']).toBe('dark');
  render(<ThemeToggle />);
  expect(screen.getByRole('button', { name: uiTexts.darkTheme }).getAttribute('aria-pressed')).toBe('true');
});

test('without a usable localStorage (private window) the switch still works, only not stored', () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('QuotaExceededError');
  });
  render(<ThemeToggle />);

  fireEvent.click(screen.getByRole('button', { name: uiTexts.darkTheme }));
  expect(document.documentElement.dataset['theme']).toBe('dark');
});
