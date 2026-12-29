import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { BulkActionsExample } from './bulk-actions-example.tsx';

afterEach(cleanup);
test('partial success keeps only the failed selection; trying again processes that selection', () => {
  render(<BulkActionsExample />);
  fireEvent.click(screen.getByRole('checkbox', { name: 'Select all visible example accounts' }));
  expect(screen.getByText('2 selected')).toBeDefined();
  fireEvent.click(screen.getByRole('button', { name: 'Process' }));
  expect(screen.getByRole('checkbox', { name: 'Select Anna Vaughan' }).hasAttribute('disabled')).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Finish' }));
  expect(screen.getByRole('alert').textContent).toBe('1 processed; 1 failed.');
  const table = screen.getByRole('table');
  const selected = within(table).getAllByRole('checkbox', { checked: true });
  expect(selected).toHaveLength(1);
  expect(selected[0]).toBe(screen.getByLabelText('Select Bert Johnson'));
  fireEvent.click(screen.getByRole('button', { name: 'Process' }));
  fireEvent.click(screen.getByRole('button', { name: 'Finish' }));
  expect(screen.getByText('1 processed; 0 failed.')).toBeDefined();
  expect(screen.getByText('0 selected')).toBeDefined();
  expect(within(table).queryAllByRole('checkbox', { checked: true })).toHaveLength(0);
});
