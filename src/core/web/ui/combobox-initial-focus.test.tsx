import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { StrictMode, useLayoutEffect, useRef } from 'react';
import { afterAll, afterEach, beforeAll, expect, test, vi } from 'vitest';
import { Combobox, type ComboboxProps } from './combobox.tsx';

beforeAll(() => {
  Object.defineProperty(Element.prototype, 'scrollIntoView', { value: vi.fn(), configurable: true });
});
afterAll(() => {
  Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
});
afterEach(cleanup);

const options = [
  { value: 'user', label: 'User' },
  { value: 'admin', label: 'Administrator' },
];

function ParentFocusCombobox(props: ComboboxProps) {
  const input = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    input.current?.focus();
  }, []);
  return <Combobox {...props} ref={input} />;
}

// ui-collections/AC-2, ui-collections/AC-4: focus opens without changing a choice.
test.each([false, true])('autofocus on mount keeps the popup open (StrictMode: %s)', (strict) => {
  const change = vi.fn();
  const combobox = <Combobox autoFocus aria-label="Role" value="user" onValueChange={change} options={options} />;
  render(strict ? <StrictMode>{combobox}</StrictMode> : combobox);

  const input = screen.getByRole('combobox', { name: 'Role' });
  expect(document.activeElement).toBe(input);
  expect(change).not.toHaveBeenCalled();
  expect(input.getAttribute('aria-expanded')).toBe('true');
  expect(input.getAttribute('aria-controls')).toBe(screen.getByRole('listbox', { name: 'Role' }).id);
  expect(screen.getAllByRole('option')).toHaveLength(2);
  expect(screen.getByRole('option', { name: 'User' }).getAttribute('aria-selected')).toBe('true');
  expect(screen.getByDisplayValue('User')).toBe(input);
});

test('focus from the layout effect of the parent opens on mount in StrictMode', () => {
  const change = vi.fn();
  render(
    <StrictMode>
      <ParentFocusCombobox aria-label="Role" value="user" onValueChange={change} options={options} />
    </StrictMode>,
  );

  const input = screen.getByRole('combobox', { name: 'Role' });
  expect(document.activeElement).toBe(input);
  expect(change).not.toHaveBeenCalled();
  expect(input.getAttribute('aria-expanded')).toBe('true');
  expect(input.getAttribute('aria-controls')).toBe(screen.getByRole('listbox', { name: 'Role' }).id);
  expect(screen.getAllByRole('option')).toHaveLength(2);
});

// ui-collections/AC-2, ui-collections/AC-3: cancelling stays in effect as long as the input keeps focus.
test('Escape keeps the popup closed after a rerender with the same props', () => {
  const change = vi.fn();
  const props = { 'aria-label': 'Role', value: 'user', onValueChange: change, options };
  const view = render(<Combobox {...props} />);
  const input = screen.getByRole('combobox');
  act(() => {
    input.focus();
  });
  expect(screen.getByRole('listbox')).toBeDefined();
  fireEvent.change(input, { target: { value: 'admin' } });
  fireEvent.keyDown(input, { key: 'Escape' });
  view.rerender(<Combobox {...props} />);

  expect(document.activeElement).toBe(input);
  expect(input.getAttribute('aria-expanded')).toBe('false');
  expect(screen.queryByRole('listbox')).toBeNull();
  expect(screen.getByDisplayValue('User')).toBe(input);
  expect(change).not.toHaveBeenCalled();
});

// ui-collections/AC-2, ui-collections/AC-3, ui-collections/AC-4: parent synchronisation closes and cancels.
test.each([
  { name: 'value', update: { value: 'admin' }, label: 'Administrator' },
  { name: 'resetKey', update: { resetKey: 1 }, label: 'User' },
  { name: 'disabled', update: { disabled: true }, label: 'User' },
  { name: 'readOnly', update: { readOnly: true }, label: 'User' },
])('a later $name change closes the popup and discards the search text', ({ update, label }) => {
  const change = vi.fn();
  const props = { 'aria-label': 'Role', value: 'user', onValueChange: change, options };
  const view = render(<Combobox {...props} />);
  const input = screen.getByRole('combobox');
  act(() => {
    input.focus();
  });
  fireEvent.change(input, { target: { value: 'admin' } });
  fireEvent.keyDown(input, { key: 'ArrowDown' });
  expect(screen.getByRole('listbox')).toBeDefined();
  expect(input.getAttribute('aria-activedescendant')).toBe(screen.getByRole('option', { name: 'Administrator' }).id);

  view.rerender(<Combobox {...props} {...update} />);

  expect(input.getAttribute('aria-expanded')).toBe('false');
  expect(input.getAttribute('aria-activedescendant')).toBeNull();
  expect(screen.queryByRole('listbox')).toBeNull();
  expect(screen.getByDisplayValue(label)).toBe(input);
  expect(change).not.toHaveBeenCalled();
});
