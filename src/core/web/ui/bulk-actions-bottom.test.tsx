import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { BulkActions } from './bulk-actions.tsx';
import { Button } from './button.tsx';

afterEach(() => {
  cleanup();
  document.documentElement.removeAttribute('data-bottom-bar');
  document.documentElement.removeAttribute('style');
});

const props = { label: 'Actions for this order', clearLabel: 'Clear', onClear: () => undefined };

function bar(selectedCount: number, summary: string, placement?: 'bottom') {
  return (
    <BulkActions {...props} selectedCount={selectedCount} summary={summary} {...(placement ? { placement } : {})}>
      <Button>Choose member</Button>
    </BulkActions>
  );
}

test('trial-screen/AC-10: without placement the elements and classes are as before', () => {
  const view = render(bar(0, '0 selected'));
  const box = view.container.firstElementChild;
  expect(box?.className).toBe(
    'surface flex flex-col gap-3 rounded-card border-card-width bg-card p-6 text-card-foreground',
  );
  expect([...(box?.children ?? [])].map((child) => [child.tagName, child.className])).toStrictEqual([
    ['P', 'text-sm font-medium'],
    ['FIELDSET', 'flex min-w-0 flex-wrap gap-2'],
  ]);
  expect(document.documentElement.hasAttribute('data-bottom-bar')).toBe(false);
});

test('trial-screen/AC-10: at the bottom only the status line is there without a selection, and it announces the first', () => {
  const view = render(bar(0, '', 'bottom'));
  const status = screen.getByRole('status');
  expect(view.container.firstElementChild?.getAttribute('class')).toBeNull();
  expect(view.container.firstElementChild?.children).toHaveLength(1);
  expect(screen.queryByRole('button')).toBeNull();

  view.rerender(bar(1, '1 product', 'bottom'));
  expect(screen.getByRole('status')).toBe(status);
  expect(status.textContent).toBe('1 product');
  expect(screen.getByRole('button', { name: 'Clear' })).toBeDefined();
  expect(screen.getByRole('button', { name: 'Choose member' })).toBeDefined();
});

test('trial-screen/AC-10: at the bottom the page knows the room of the bar only while it shows', () => {
  const root = document.documentElement;
  const view = render(bar(1, '1 product', 'bottom'));
  expect(root.hasAttribute('data-bottom-bar')).toBe(true);
  view.rerender(bar(0, '', 'bottom'));
  expect(root.hasAttribute('data-bottom-bar')).toBe(false);
  view.rerender(bar(2, '2 products', 'bottom'));
  view.unmount();
  expect(root.hasAttribute('data-bottom-bar')).toBe(false);
});
