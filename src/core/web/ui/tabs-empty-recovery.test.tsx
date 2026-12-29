import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { Tabs } from './tabs.tsx';

afterEach(cleanup);

const items = [
  { id: 'disabled', label: 'Off', content: 'Disabled', disabled: true },
  { id: 'first', label: 'First', content: 'First content' },
  { id: 'second', label: 'Second', content: 'Second content' },
];

function expectSelected(label: string, content: string) {
  expect(screen.getByRole('tab', { name: label }).getAttribute('aria-selected')).toBe('true');
  expect(screen.getByRole('tabpanel').textContent).toBe(content);
}

// ui-data-display/AC-4, ui-data-display/AC-8
test('tabs loaded later choose the first enabled tab and keep it when reordered', () => {
  const { rerender } = render(<Tabs label="Case file" items={[]} />);
  expect(screen.queryByRole('tabpanel')).toBeNull();
  rerender(<Tabs label="Case file" items={items} />);
  expectSelected('First', 'First content');
  rerender(<Tabs label="Case file" items={items.toReversed()} />);
  expectSelected('First', 'First content');
});

// ui-data-display/AC-4, ui-data-display/AC-8
test('a collection that is fully disabled at first activates the first tab that becomes available', () => {
  const { rerender } = render(<Tabs label="Case file" items={items.map((item) => ({ ...item, disabled: true }))} />);
  expect(screen.queryByRole('tabpanel')).toBeNull();
  rerender(<Tabs label="Case file" items={items} />);
  expectSelected('First', 'First content');
});

// ui-data-display/AC-4, ui-data-display/AC-8
test('an empty intermediate state does not prevent selection recovery when new tabs appear', () => {
  const { rerender } = render(<Tabs label="Case file" items={items} />);
  fireEvent.click(screen.getByRole('tab', { name: 'Second' }));
  expectSelected('Second', 'Second content');
  rerender(<Tabs label="Case file" items={[]} />);
  expect(screen.queryByRole('tabpanel')).toBeNull();
  rerender(<Tabs label="Case file" items={items} />);
  expectSelected('First', 'First content');
});

// ui-data-display/AC-4, ui-data-display/AC-8
test('after temporarily disabling all tabs the selection recovers without stealing focus outside the tabs', () => {
  const view = (disabled: boolean) => (
    <>
      <button type="button">Outside</button>
      <Tabs label="Case file" items={disabled ? items.map((item) => ({ ...item, disabled: true })) : items} />
    </>
  );
  const { rerender } = render(view(false));
  fireEvent.click(screen.getByRole('tab', { name: 'Second' }));
  const outside = screen.getByRole('button', { name: 'Outside' });
  outside.focus();
  rerender(view(true));
  expect(screen.queryByRole('tabpanel')).toBeNull();
  rerender(view(false));
  expectSelected('First', 'First content');
  expect(document.activeElement).toBe(outside);
});

// ui-data-display/AC-8
test('an explicit unknown defaultValue stays unknown after loading and emptying', () => {
  const view = (loaded: boolean) => <Tabs label="Case file" items={loaded ? items : []} defaultValue="missing" />;
  const { rerender } = render(view(false));
  rerender(view(true));
  expect(screen.queryByRole('tabpanel')).toBeNull();
  expect(screen.getByRole('tab', { name: 'First' }).tabIndex).toBe(0);
  rerender(view(false));
  rerender(view(true));
  expect(screen.queryByRole('tabpanel')).toBeNull();
});

// ui-data-display/AC-8
test('a controlled value stays leading and loading triggers no choice callback', () => {
  const onValueChange = vi.fn();
  const view = (value: string, loaded: boolean) => (
    <Tabs label="Case file" items={loaded ? items : []} value={value} onValueChange={onValueChange} />
  );
  const { rerender } = render(view('missing', false));
  rerender(view('missing', true));
  expect(screen.queryByRole('tabpanel')).toBeNull();
  rerender(view('second', true));
  expectSelected('Second', 'Second content');
  rerender(view('second', false));
  rerender(view('second', true));
  expectSelected('Second', 'Second content');
  expect(onValueChange).not.toHaveBeenCalled();
});
