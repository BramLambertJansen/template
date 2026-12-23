import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { DataTable } from './data-table.tsx';

// "Meer laden" is busy, not disabled, so the focus stays on the button.
afterEach(cleanup);

const states = [
  ['tijdens het laden', { busy: false, loading: true }],
  ['bij een bezige tabel', { busy: true, loading: false }],
] as const;

for (const [name, state] of states) {
  test(`"Meer laden" ${name}: geen disabled, wel aria-disabled, en een klik laadt niets`, () => {
    const onLoadMore = vi.fn();
    render(
      <DataTable
        rows={[{ id: '1' }]}
        getRowId={(row) => row.id}
        columns={[{ id: 'id', header: 'Id', cell: (row) => row.id }]}
        label="Lijst"
        busy={state.busy}
        loadMore={{ hasMore: true, loading: state.loading, onLoadMore, label: 'Meer', loadingLabel: 'Meer' }}
      />,
    );
    const button = screen.getByRole('button', { name: 'Meer' });
    button.focus();
    expect(button.hasAttribute('disabled')).toBe(false);
    expect(button.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(button);
    expect(onLoadMore).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(button);
  });
}
