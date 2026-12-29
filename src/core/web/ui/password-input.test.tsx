import { uiTexts } from '../copy/ui.ts';
import { createRef } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { PasswordInput } from './password-input.tsx';

afterEach(cleanup);

test('showing and hiding keeps the same field, ref, value, autocomplete and accessible link', () => {
  const ref = createRef<HTMLInputElement>();
  const blur = vi.fn();
  render(
    <PasswordInput
      ref={ref}
      aria-label="Password"
      defaultValue="secret"
      autoComplete="current-password"
      onBlur={blur}
      aria-invalid
      aria-describedby="error"
    />,
  );
  const input = screen.getByLabelText('Password');
  const toggle = screen.getByRole('button', { name: uiTexts.visibilityToggle });
  expect(ref.current).toBe(input);
  expect(input.getAttribute('type')).toBe('password');
  expect(toggle.getAttribute('aria-controls')).toBe(input.id);
  expect(toggle.getAttribute('type')).toBe('button');
  fireEvent.click(toggle);
  expect(screen.getByLabelText('Password')).toBe(input);
  expect(input.getAttribute('type')).toBe('text');
  expect(ref.current?.value).toBe('secret');
  expect(input.getAttribute('autocomplete')).toBe('current-password');
  expect(input.getAttribute('aria-invalid')).toBe('true');
  expect(input.getAttribute('aria-describedby')).toBe('error');
  expect(input.getAttribute('autocapitalize')).toBe('none');
  expect(input.getAttribute('spellcheck')).toBe('false');
  expect(toggle.getAttribute('aria-pressed')).toBe('true');
  fireEvent.blur(input);
  expect(blur).toHaveBeenCalledOnce();
  fireEvent.click(toggle);
  expect(input.getAttribute('type')).toBe('password');
});

test('instances get unique ids and only their own visibility; disabled also applies to the toggle', () => {
  render(
    <>
      <PasswordInput aria-label="First" />
      <PasswordInput aria-label="Second" disabled />
    </>,
  );
  const first = screen.getByLabelText('First');
  const second = screen.getByLabelText('Second');
  expect(first.id).not.toBe(second.id);
  const toggles = screen.getAllByRole('button');
  expect(toggles[1]?.hasAttribute('disabled')).toBe(true);
  expect(second.hasAttribute('disabled')).toBe(true);
  fireEvent.click(toggles[0] ?? first);
  expect(first.getAttribute('type')).toBe('text');
  expect(second.getAttribute('type')).toBe('password');
});
