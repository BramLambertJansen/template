import { createRef } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { DateInput } from './date-input.tsx';

afterEach(cleanup);

test('the native date field keeps YYYY-MM-DD, empty input, ref, focus, limits and accessibility attributes', () => {
  const ref = createRef<HTMLInputElement>();
  const change = vi.fn();
  const blur = vi.fn();
  render(
    <DateInput
      ref={ref}
      aria-label="Date"
      name="date"
      defaultValue="2026-10-20"
      min="2026-10-01"
      max="2026-10-31"
      step="2"
      onChange={change}
      onBlur={blur}
      aria-invalid
      aria-describedby="error"
    />,
  );
  const input = screen.getByLabelText('Date');
  expect(ref.current).toBe(input);
  expect(ref.current?.type).toBe('date');
  expect(ref.current?.value).toBe('2026-10-20');
  expect(ref.current?.validity.stepMismatch).toBe(true);
  fireEvent.change(input, { target: { value: '2026-09-30' } });
  expect(change).toHaveBeenCalledOnce();
  expect(ref.current?.validity.rangeUnderflow).toBe(true);
  fireEvent.change(input, { target: { value: '2026-11-01' } });
  expect(ref.current?.validity.rangeOverflow).toBe(true);
  fireEvent.change(input, { target: { value: '' } });
  expect(ref.current?.value).toBe('');
  ref.current?.focus();
  expect(document.activeElement).toBe(input);
  fireEvent.blur(input);
  expect(blur).toHaveBeenCalledOnce();
  expect(input.getAttribute('aria-invalid')).toBe('true');
  expect(input.getAttribute('aria-describedby')).toBe('error');
});

test('disabled and readOnly stay native properties', () => {
  render(<DateInput aria-label="Date" disabled readOnly />);
  const input = screen.getByLabelText('Date');
  expect(input.hasAttribute('disabled')).toBe(true);
  expect(input.hasAttribute('readonly')).toBe(true);
});
