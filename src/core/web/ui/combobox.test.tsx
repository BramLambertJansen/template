import { uiTexts } from '../copy/ui.ts';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterAll, beforeAll, afterEach, expect, test, vi } from 'vitest';
import { Combobox } from './combobox.tsx';

beforeAll(() => {
  Object.defineProperty(Element.prototype, 'scrollIntoView', { value: vi.fn(), configurable: true });
});
afterAll(() => {
  Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
});
afterEach(cleanup);

const options = [
  { value: 'user', label: 'User' },
  { value: 'off', label: 'Uitgeschakeld', disabled: true },
  { value: 'admin', label: 'Administrator' },
];

function Example() {
  const [value, setValue] = useState('user');
  return (
    <Combobox
      aria-label="Role"
      value={value}
      onValueChange={setValue}
      options={options}
      clearable
      clearLabel="Clear choice"
      emptyText={uiTexts.noResults}
    />
  );
}

// ui-collections/AC-2, ui-collections/AC-3
test('AC-2/3: filtering and canceling keep the choice; explicitly choosing and clearing change it', () => {
  render(<Example />);
  const input = screen.getByRole('combobox', { name: 'Role' });
  fireEvent.focus(input);
  expect(screen.getAllByRole('option')).toHaveLength(3);
  fireEvent.change(input, { target: { value: '  ADMIN  ' } });
  expect(screen.getAllByRole('option')).toHaveLength(1);
  fireEvent.keyDown(input, { key: 'Escape' });
  expect(screen.getByDisplayValue('User')).toBe(input);
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: 'admin' } });
  fireEvent.keyDown(input, { key: 'ArrowDown' });
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(screen.getByDisplayValue('Administrator')).toBe(input);
  expect(input.getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(screen.getByRole('button', { name: 'Clear choice' }));
  expect(screen.getByDisplayValue('')).toBe(input);
  expect(document.activeElement).toBe(input);
});

// ui-collections/AC-3, ui-collections/AC-4
test('AC-3/4: arrows skip disabled, stop at the edges and keep input focus', () => {
  render(<Example />);
  const input = screen.getByRole('combobox');
  input.focus();
  fireEvent.keyDown(input, { key: 'ArrowDown' });
  fireEvent.keyDown(input, { key: 'ArrowDown' });
  const active = input.getAttribute('aria-activedescendant');
  expect(active).toBe(screen.getByRole('option', { name: 'Administrator' }).id);
  fireEvent.keyDown(input, { key: 'ArrowDown' });
  expect(input.getAttribute('aria-activedescendant')).toBe(active);
  expect(document.activeElement).toBe(input);
  fireEvent.keyDown(input, { key: 'ArrowUp' });
  expect(input.getAttribute('aria-activedescendant')).toBe(screen.getByRole('option', { name: 'User' }).id);
});

// ui-collections/AC-3
test('AC-3: Enter during IME does not choose and explicitly choosing does not submit', () => {
  const change = vi.fn();
  const submit = vi.fn((event: React.SubmitEvent) => {
    event.preventDefault();
  });
  render(
    <form onSubmit={submit}>
      <Combobox aria-label="Role" value="" onValueChange={change} options={options} />
    </form>,
  );
  const input = screen.getByRole('combobox');
  fireEvent.focus(input);
  fireEvent.keyDown(input, { key: 'ArrowDown' });
  fireEvent.compositionStart(input);
  fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
  expect(change).not.toHaveBeenCalled();
  fireEvent.compositionEnd(input);
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(change).toHaveBeenCalledWith('user');
  expect(submit).not.toHaveBeenCalled();
});

// ui-collections/AC-2, ui-collections/AC-3
test.each(['Tab', 'Escape'])('AC-2/3: %s discards the search text without a commit', (key) => {
  const change = vi.fn();
  render(<Combobox aria-label="Role" value="user" onValueChange={change} options={options} />);
  const input = screen.getByRole('combobox');
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: 'admin' } });
  fireEvent.keyDown(input, { key });
  expect(change).not.toHaveBeenCalled();
  expect(screen.getByDisplayValue('User')).toBe(input);
});

// ui-collections/AC-3
test('AC-3: pointer chooses an enabled option and a disabled control does not open or clear', () => {
  const change = vi.fn();
  const { rerender } = render(<Combobox aria-label="Role" value="user" onValueChange={change} options={options} />);
  fireEvent.focus(screen.getByRole('combobox'));
  fireEvent.click(screen.getByRole('option', { name: 'Uitgeschakeld' }));
  expect(change).not.toHaveBeenCalled();
  fireEvent.pointerDown(screen.getByRole('option', { name: 'Administrator' }), { pointerType: 'touch' });
  fireEvent.click(screen.getByRole('option', { name: 'Administrator' }));
  expect(change).toHaveBeenCalledWith('admin');
  change.mockClear();
  rerender(
    <Combobox
      aria-label="Role"
      value="user"
      onValueChange={change}
      options={options}
      disabled
      clearable
      clearLabel="Clear choice"
    />,
  );
  expect(screen.getByRole('combobox').hasAttribute('disabled')).toBe(true);
  fireEvent.focus(screen.getByRole('combobox'));
  fireEvent.keyDown(screen.getByRole('combobox'), { key: 'ArrowDown' });
  expect(screen.queryByRole('listbox')).toBeNull();
  const clear = screen.queryByRole('button', { name: 'Clear choice' });
  if (clear) fireEvent.click(clear);
  expect(change).not.toHaveBeenCalled();
});

// ui-collections/AC-4
test('AC-4: changing options removes active ids without a replacement choice', () => {
  const change = vi.fn();
  const { rerender } = render(
    <Combobox
      aria-label="Role"
      value="user"
      onValueChange={change}
      options={options}
      placeholder="Choose"
      emptyText={uiTexts.noResults}
    />,
  );
  const input = screen.getByRole('combobox');
  fireEvent.focus(input);
  fireEvent.keyDown(input, { key: 'ArrowDown' });
  rerender(
    <Combobox
      aria-label="Role"
      value="user"
      onValueChange={change}
      options={[]}
      placeholder="Choose"
      emptyText={uiTexts.noResults}
    />,
  );
  expect(screen.queryByRole('option')).toBeNull();
  expect(input.getAttribute('aria-activedescendant') || null).toBeNull();
  expect(screen.getByText(uiTexts.noResults)).toBeDefined();
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(change).not.toHaveBeenCalled();
  expect(screen.getByPlaceholderText('Choose')).toBe(input);
  expect(screen.getByDisplayValue('')).toBe(input);
});

// ui-collections/AC-4
test('AC-4: two instances have unique popup ids and a named listbox', () => {
  render(
    <>
      <Example />
      <Example />
    </>,
  );
  const inputs = screen.getAllByRole('combobox');
  const ids = inputs.map((input) => {
    fireEvent.focus(input);
    const popup = screen.getByRole('listbox', { name: 'Role' });
    expect(input.getAttribute('aria-controls')).toBe(popup.id);
    expect(screen.getByRole('option', { name: 'User' }).getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(input, { key: 'Escape' });
    return popup.id;
  });
  expect(new Set(ids).size).toBe(2);
});

// ui-collections/AC-2, ui-collections/AC-4
test('AC-2/4: an outside click restores the chosen label without a commit; no matches gets no active option', () => {
  const change = vi.fn();
  render(
    <Combobox aria-label="Role" value="user" onValueChange={change} options={options} emptyText={uiTexts.noResults} />,
  );
  const input = screen.getByRole('combobox');
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: 'unknown' } });
  fireEvent.keyDown(input, { key: 'ArrowDown' });
  expect(input.getAttribute('aria-activedescendant')).toBeNull();
  expect(screen.getByRole('status').textContent).toBe(uiTexts.noResults);
  fireEvent.pointerDown(document.body);
  expect(screen.queryByRole('listbox')).toBeNull();
  expect(screen.getByDisplayValue('User')).toBe(input);
  expect(change).not.toHaveBeenCalled();
});

// ui-collections/AC-3, ui-collections/AC-4
test('AC-3/4: only disabled options stay unselectable, also after arrows and Enter', () => {
  const change = vi.fn();
  render(
    <Combobox
      aria-label="Role"
      value=""
      onValueChange={change}
      options={[{ value: 'off', label: 'Uitgeschakeld', disabled: true }]}
    />,
  );
  const input = screen.getByRole('combobox');
  fireEvent.focus(input);
  fireEvent.keyDown(input, { key: 'ArrowDown' });
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(input.getAttribute('aria-activedescendant')).toBeNull();
  expect(change).not.toHaveBeenCalled();
});

test.each([
  { invalid: [{ value: '', label: 'Empty' }] },
  {
    invalid: [
      { value: 'same', label: 'Eén' },
      { value: 'same', label: 'Two' },
    ],
  },
])('AC-4: empty or duplicate option values are explicitly refused', ({ invalid }) => {
  expect(() =>
    render(<Combobox aria-label="Role" value="" options={invalid} onValueChange={() => undefined} />),
  ).toThrow('Combobox option values must be unique and non-empty');
});
