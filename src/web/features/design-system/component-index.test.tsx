import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { useState } from 'react';
import { ComponentIndex } from './component-index.tsx';

afterEach(cleanup);

function ControlledIndex() {
  const [search, setSearch] = useState('');
  return <ComponentIndex search={search} onSearchChange={setSearch} onShow={() => undefined} />;
}

// Spec designsystem-toolbox/AC-4: the list stays closed until you search or open it.
test('the list with all components is closed and opens when searching', () => {
  render(<ControlledIndex />);
  expect(screen.getByRole('button', { name: 'List of all components' }).getAttribute('aria-expanded')).toBe('false');
  expect(screen.queryByRole('table')).toBeNull();
  fireEvent.change(screen.getByLabelText('Search components'), { target: { value: 'tabs' } });
  expect(screen.getByRole('button', { name: 'List of all components' }).getAttribute('aria-expanded')).toBe('true');
  expect(screen.getByRole('row', { name: /^Tabs Data display/ })).toBeTruthy();
});

test('the real source index also shows RouteError, NotFound and the internal ToastCard', () => {
  render(<ControlledIndex />);
  fireEvent.click(screen.getByRole('button', { name: 'List of all components' }));
  const table = screen.getByRole('table');
  for (const name of ['Button', 'RouteError', 'NotFound', 'ToastCard']) {
    expect(within(table).getByText(name)).toBeTruthy();
  }
  expect(
    within(table).getByText('variant: destructive, ghost, outline, primary, secondary; size: icon, md'),
  ).toBeTruthy();
});

test('searching for a variant finds the reusable component', () => {
  render(<ControlledIndex />);
  fireEvent.change(screen.getByLabelText('Search components'), { target: { value: 'destructive' } });
  expect(screen.getByRole('row', { name: /^Button / })).toBeTruthy();
});

test('designsystem-toolbox/AC-10: a word of the purpose line finds the component, with that line in its row', () => {
  render(<ControlledIndex />);
  fireEvent.change(screen.getByLabelText('Search components'), { target: { value: 'kebab' } });
  const row = screen.getByRole('row', { name: /^DropdownMenu / });
  expect(within(row).getByText(/^Opens a list of actions .* kebab\.$/)).toBeTruthy();
  expect(screen.getByRole('status').textContent).toMatch(/^1 of \d+ components$/);
});

// designsystem-toolbox/AC-9: source path and import name appear only in facts.mjs components (ADR 0048, revised in
// #501).
test('designsystem-toolbox/AC-9: searching shows the found component without source path or import name', () => {
  render(<ControlledIndex />);
  fireEvent.change(screen.getByLabelText('Search components'), { target: { value: 'routeerror' } });
  const headers = screen.getAllByRole('columnheader').map((header) => header.textContent);
  expect(headers).toStrictEqual(['Component', 'Tab', 'What it is for', 'Variants', 'Example']);
  const row = screen.getByRole('row', { name: /^RouteError Notices and status/ });
  expect(within(row).queryByText('src/core/web/ui/route-error.tsx')).toBeNull();
  expect(within(row).queryByText(/Public|Internal/)).toBeNull();
  fireEvent.change(screen.getByLabelText('Search components'), { target: { value: 'route-error.tsx' } });
  expect(screen.queryByRole('row', { name: /^RouteError / })).toBeNull();
  // Back to the name, so the checks below apply to the found RouteError row again.
  fireEvent.change(screen.getByLabelText('Search components'), { target: { value: 'routeerror' } });
  expect(screen.queryByRole('row', { name: /^Button / })).toBeNull();
  expect(screen.getByRole('status').textContent).toMatch(/^1 of \d+ components$/);
});
