import { cleanup, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, expect, test } from 'vitest';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './table.tsx';

afterEach(cleanup);

function renderTable(regionRef?: ReturnType<typeof createRef<HTMLDivElement>>) {
  render(
    <Table label="People" regionRef={regionRef}>
      <TableBody>
        <TableRow>
          <TableCell>Anna</TableCell>
        </TableRow>
      </TableBody>
    </Table>,
  );
}

test('a cell stays on one line, and wraps with a minimum width when it holds a sentence', () => {
  render(
    <Table label="People">
      <TableBody>
        <TableRow>
          <TableCell>Anna</TableCell>
          <TableCell wrap>Works on Mondays and answers the phone.</TableCell>
        </TableRow>
      </TableBody>
    </Table>,
  );
  const [name, sentence] = screen.getAllByRole('cell').map((cell) => [...cell.classList]);
  expect(name).toContain('whitespace-nowrap');
  expect(sentence).toContain('min-w-64');
  expect(sentence).not.toContain('whitespace-nowrap');
});

test('regionRef points to the focusable region wrapper with name and focus ring', () => {
  const ref = createRef<HTMLDivElement>();
  renderTable(ref);
  const region = screen.getByRole('region', { name: 'People' });
  expect(ref.current).toBe(region);
  expect(region.tabIndex).toBe(0);
  expect(region.className).toContain('focus-visible:ring-2');
  ref.current?.focus();
  expect(document.activeElement).toBe(region);
});

test('the table itself has no name or tabIndex of its own: no double accessible name', () => {
  renderTable();
  const table = screen.getByRole('table');
  expect(table.hasAttribute('aria-label')).toBe(false);
  expect(table.hasAttribute('tabindex')).toBe(false);
  expect(screen.queryByRole('table', { name: 'People' })).toBeNull();
});

// A display other than table drops the meaning in some browsers, so the parts say their role themselves.
test('ui-data-display/AC-20: every part writes out its role, and a role of the caller wins', () => {
  const { container } = render(
    <Table label="People">
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        <TableRow>
          <TableHead scope="row">Anna</TableHead>
          <TableCell>User</TableCell>
        </TableRow>
      </TableBody>
    </Table>,
  );
  const roles = [...container.querySelectorAll('table, thead, tbody, tr, th, td')].map(
    (element) => `${element.tagName.toLowerCase()} ${element.getAttribute('role') ?? '-'}`,
  );
  expect(roles).toStrictEqual([
    'table table',
    'thead rowgroup',
    'tr row',
    'th columnheader',
    'tbody rowgroup',
    'tr row',
    'th rowheader',
    'td cell',
  ]);
  cleanup();
  render(
    <Table label="Grid" role="grid">
      <TableBody role="presentation">
        <TableRow role="none">
          <TableHead role="gridcell">a</TableHead>
          <TableCell role="gridcell">b</TableCell>
        </TableRow>
      </TableBody>
    </Table>,
  );
  expect(screen.getByRole('grid').querySelector('tbody')?.getAttribute('role')).toBe('presentation');
  expect(screen.getAllByRole('gridcell', { hidden: true })).toHaveLength(2);
});
