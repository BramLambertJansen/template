import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { DescriptionList } from './description-list.tsx';
import { List, ListItem } from './list.tsx';
import { Button } from './button.tsx';

afterEach(cleanup);

// ui-collections/AC-7
test('AC-7: list items keep title, description, decoration and independent action apart', () => {
  const action = vi.fn();
  render(
    <List aria-label="Users">
      <ListItem
        title="Anna"
        description="User"
        leading={<span>Decoratie</span>}
        actions={<Button onClick={action}>Bekijken Anna</Button>}
      />
      <ListItem title="Bert" />
    </List>,
  );
  const list = screen.getByRole('list', { name: 'Users' });
  expect(list.tagName).toBe('UL');
  expect(within(list).getAllByRole('listitem')).toHaveLength(2);
  expect(screen.getByText('Decoration').closest('[aria-hidden="true"]')).toBeTruthy();
  fireEvent.click(screen.getByText('Anna'));
  expect(action).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'View Anna' }));
  expect(action).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('button').parentElement?.closest('button')).toBeNull();
});

// ui-collections/AC-7
test('AC-7: metadata uses native term/value and keeps the matching content when reordered', () => {
  const { rerender } = render(
    <DescriptionList
      items={[
        { id: 'name', term: 'Name', value: 'Anna' },
        { id: 'role', term: 'Role', value: 'Administrator' },
      ]}
    />,
  );
  expect(screen.getByText('Name').tagName).toBe('DT');
  expect(screen.getByText('Anna').tagName).toBe('DD');
  const name = screen.getByText('Name');
  rerender(
    <DescriptionList
      items={[
        { id: 'role', term: 'Role', value: 'User' },
        { id: 'name', term: 'Name', value: 'Bert' },
      ]}
    />,
  );
  expect(screen.getByText('Name')).toBe(name);
  expect(name.nextElementSibling?.textContent).toBe('Bert');
  expect(screen.getByText('Role').nextElementSibling?.textContent).toBe('User');
});

test('AC-7: empty collections invent no items, data or selectable controls', () => {
  const { container } = render(
    <>
      <List aria-label="Empty">{null}</List>
      <DescriptionList items={[]} />
    </>,
  );
  expect(screen.queryByRole('listitem')).toBeNull();
  expect(container.querySelector('dl')?.childElementCount).toBe(0);
  expect(screen.queryByRole('button')).toBeNull();
});
