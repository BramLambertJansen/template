import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { BulkActions } from './bulk-actions.tsx';
import { Button } from './button.tsx';

afterEach(cleanup);
test('no selection and busy block all actions; the status stays reachable', () => {
  const onClear = vi.fn();
  const run = vi.fn();
  const props = { selectedCount: 0, summary: '0 selected', label: 'Selection actions', clearLabel: 'Clear', onClear };
  const view = render(
    <BulkActions {...props}>
      <Button onClick={run}>Process items</Button>
    </BulkActions>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
  fireEvent.click(screen.getByRole('button', { name: 'Process items' }));
  expect(onClear).not.toHaveBeenCalled();
  expect(run).not.toHaveBeenCalled();
  const status = screen.getByRole('status');
  view.rerender(
    <BulkActions {...props} selectedCount={2} summary="2 selected" busy>
      <Button onClick={run}>Process items</Button>
    </BulkActions>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Process items' }));
  expect(run).not.toHaveBeenCalled();
  expect(screen.getByRole('status')).toBe(status);
  view.rerender(
    <BulkActions {...props} selectedCount={2} summary="2 selected">
      <Button onClick={run}>Process items</Button>
    </BulkActions>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Process items' }));
  fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
  expect(run).toHaveBeenCalledOnce();
  expect(onClear).toHaveBeenCalledOnce();
});
