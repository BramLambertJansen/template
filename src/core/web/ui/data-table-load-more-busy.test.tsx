import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { DataTable } from './data-table.tsx';

// "Meer laden" is busy, not disabled, so the focus stays on the button.
afterEach(cleanup);

const states = [
  ['while loading', { busy: false, loading: true }],
  ['on a busy table', { busy: true, loading: false }],
] as const;

for (const [name, state] of states) {
  test(`"Load more" ${name}: not disabled but aria-disabled, and a click loads nothing`, () => {
    const onLoadMore = vi.fn();
    render(
      <DataTable
        rows={[{ id: '1' }]}
        getRowId={(row) => row.id}
        columns={[{ id: 'id', header: 'Id', cell: (row) => row.id }]}
        label="List"
        busy={state.busy}
        loadMore={{ hasMore: true, loading: state.loading, onLoadMore, label: 'More', loadingLabel: 'More' }}
      />,
    );
    const button = screen.getByRole('button', { name: 'More' });
    button.focus();
    expect(button.hasAttribute('disabled')).toBe(false);
    expect(button.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(button);
    expect(onLoadMore).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(button);
  });
}
