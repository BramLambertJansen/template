import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { ListToolbar } from './list-toolbar.tsx';
import { Select } from './select.tsx';

// Spec field-as-one: what Select passes on, and when it calls onBlur.
afterEach(cleanup);

const options = [
  { value: 'user', label: 'User' },
  { value: 'off', label: 'Suspended', disabled: true },
  { value: 'admin', label: 'Administrator' },
];
const isDisabled = () =>
  screen.getAllByRole('option').map((option) => option instanceof HTMLOptionElement && option.disabled);

test('field-as-one/AC-17: an option with disabled: true is disabled and the others are not', () => {
  render(<Select aria-label="Role" options={options} />);

  expect(isDisabled()).toStrictEqual([false, true, false]);
});

test('field-as-one/AC-17: so through a filter of ListToolbar that is not searchable', () => {
  render(
    <ListToolbar
      searchLabel="Search"
      query=""
      onQueryChange={() => undefined}
      sortLabel="Sort"
      sort="name"
      sortOptions={[]}
      onSortChange={() => undefined}
      onClear={() => undefined}
      filters={[{ id: 'role', label: 'Role', value: 'user', options, onChange: () => undefined }]}
    />,
  );

  expect(isDisabled()).toStrictEqual([false, true, false]);
});

// Regression check: these land on the <select> today.
test('field-as-one/AC-18: className, id, ref, name, defaultValue, aria-* and onChange land on the select', () => {
  const ref = vi.fn<(element: HTMLSelectElement | null) => void>();
  const change = vi.fn<(value: string) => void>();
  render(
    <Select
      aria-label="Role"
      className="own-class"
      id="own-id"
      ref={ref}
      name="role"
      defaultValue="admin"
      aria-describedby="hint"
      aria-invalid
      onChange={(event) => {
        change(event.target.value);
      }}
      options={options}
    />,
  );
  const select = screen.getByRole('combobox', { name: 'Role' });
  if (!(select instanceof HTMLSelectElement)) throw new Error('not a select');

  expect(select.classList.contains('own-class')).toBe(true);
  expect(select.id).toBe('own-id');
  expect(ref).toHaveBeenCalledWith(select);
  expect(select.name).toBe('role');
  expect(select.value).toBe('admin');
  expect(select.getAttribute('aria-describedby')).toBe('hint');
  expect(select.getAttribute('aria-invalid')).toBe('true');
  fireEvent.change(select, { target: { value: 'user' } });
  expect(change).toHaveBeenCalledExactlyOnceWith('user');
});

// In jsdom there is no picker: the focus events of the browser's open list, sent by hand. In that list the focus is on
// an option of the select.
function renderWithNeighbours() {
  const blur = vi.fn();
  render(
    <>
      <Select aria-label="Role" onBlur={blur} options={options} />
      <Select aria-label="Other" options={[{ value: 'x', label: 'Elsewhere' }]} />
      <button type="button">Next</button>
    </>,
  );
  return {
    blur,
    select: screen.getByRole('combobox', { name: 'Role' }),
    user: screen.getByRole('option', { name: 'User' }),
    admin: screen.getByRole('option', { name: 'Administrator' }),
    outside: screen.getByRole('button', { name: 'Next' }),
    otherOption: screen.getByRole('option', { name: 'Elsewhere' }),
  };
}

test('field-as-one/AC-33: onBlur is not called between the select and its own options', () => {
  const { blur, select, user, admin, outside } = renderWithNeighbours();
  // The spy does see the focus leave.
  fireEvent.focusOut(select, { relatedTarget: outside });
  expect(blur).toHaveBeenCalledTimes(1);
  blur.mockClear();

  fireEvent.focusOut(select, { relatedTarget: user });
  fireEvent.focusOut(user, { relatedTarget: admin });
  fireEvent.focusOut(admin, { relatedTarget: select });

  expect(blur).not.toHaveBeenCalled();
});

test('field-as-one/AC-33: onBlur is called once when the focus goes from the select or an option to elsewhere or to nothing', () => {
  const { blur, select, user, outside, otherOption } = renderWithNeighbours();
  for (const [from, to] of [
    [select, outside],
    [select, null],
    [user, outside],
    [user, null],
    [select, otherOption],
    [user, otherOption],
  ] as const) {
    blur.mockClear();
    fireEvent.focusOut(from, { relatedTarget: to });
    expect(blur, `${from.textContent.slice(0, 20)} to ${to?.textContent ?? 'nothing'}`).toHaveBeenCalledTimes(1);
  }
});
