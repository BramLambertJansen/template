import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, afterAll, expect, test, vi } from 'vitest';
import { Tabs } from './tabs.tsx';

const items = [
  { id: '__proto__', label: 'Overview', content: <input aria-label="Kept" defaultValue="begin" /> },
  { id: 'off', label: 'Off', content: 'Off', disabled: true },
  { id: 'constructor', label: 'Details', content: 'Details content' },
];
const scroll = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollIntoView');
beforeAll(() => {
  HTMLElement.prototype.scrollIntoView = vi.fn();
});
afterAll(() => {
  if (scroll === undefined) Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
  else Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', scroll);
});
afterEach(cleanup);

// ui-data-display/AC-4
test('arrows move focus with wrapping without activation; clicking keeps mounted content', () => {
  render(<Tabs label="Case file" items={items} />);
  const first = screen.getByRole('tab', { name: 'Overview' });
  const last = screen.getByRole('tab', { name: 'Details' });
  first.focus();
  fireEvent.keyDown(first, { key: 'ArrowRight' });
  expect(document.activeElement).toBe(last);
  expect(first.getAttribute('aria-selected')).toBe('true');
  fireEvent.keyDown(last, { key: 'ArrowRight' });
  expect(document.activeElement).toBe(first);
  fireEvent.keyDown(first, { key: 'End' });
  expect(document.activeElement).toBe(last);
  fireEvent.change(screen.getByLabelText('Kept'), { target: { value: 'stays' } });
  fireEvent.click(last);
  expect(screen.getByLabelText('Kept').closest('[hidden]')).toBeTruthy();
  fireEvent.click(first);
  const input = screen.getByLabelText('Kept');
  expect(input instanceof HTMLInputElement && input.value).toBe('stays');
  expect(screen.getByRole('tabpanel').getAttribute('aria-labelledby')).toBe(first.id);
  expect(first.getAttribute('aria-controls')).toBe(screen.getByRole('tabpanel').id);
});

// ui-data-display/AC-4, ui-data-display/AC-8
test('a controlled unknown value replaces nothing and callbacks do not change the prop', () => {
  const onValueChange = vi.fn();
  render(<Tabs label="Case file" items={items} value="missing" onValueChange={onValueChange} />);
  expect(screen.queryByRole('tabpanel')).toBeNull();
  expect(screen.getByRole('tab', { name: 'Overview' }).tabIndex).toBe(0);
  fireEvent.click(screen.getByRole('tab', { name: 'Details' }));
  expect(onValueChange).toHaveBeenCalledWith('constructor');
  expect(screen.queryByRole('tabpanel')).toBeNull();
});

// ui-data-display/AC-4, ui-data-display/AC-8
test('removed uncontrolled active content restores focus without stealing focus from elsewhere', () => {
  const { rerender } = render(<Tabs label="Case file" items={items} />);
  screen.getByLabelText('Kept').focus();
  rerender(<Tabs label="Case file" items={items.slice(1)} />);
  expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Details' }));
  expect(screen.getByRole('tab', { name: 'Details' }).getAttribute('aria-selected')).toBe('true');
});

// ui-data-display/AC-4, ui-data-display/AC-8
test('instances have unique relations; invalid ids are refused', () => {
  const { unmount } = render(
    <>
      <Tabs label="One" items={items} />
      <Tabs label="Two" items={items} />
    </>,
  );
  const ids = Array.from(document.querySelectorAll('[id]'), (node) => node.id);
  expect(new Set(ids).size).toBe(ids.length);
  unmount();
  expect(() => render(<Tabs label="Duplicate" items={[...items.slice(0, 1), ...items.slice(0, 1)]} />)).toThrow();
  expect(() => render(<Tabs label="Empty" items={[{ id: '', label: 'Empty', content: null }]} />)).toThrow();
});

// ui-data-display/AC-4, ui-data-display/AC-8
test('disabling the active tab restores the uncontrolled selection and removed trigger focus', () => {
  const { rerender } = render(<Tabs label="Case file" items={items} />);
  const first = screen.getByRole('tab', { name: 'Overview' });
  first.focus();
  rerender(
    <Tabs
      label="Case file"
      items={items.map((item) => (item.id === '__proto__' ? { ...item, disabled: true } : item))}
    />,
  );
  expect(screen.getByRole('tab', { name: 'Details' }).getAttribute('aria-selected')).toBe('true');
  expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Details' }));
  rerender(<Tabs label="Case file" items={items.slice(0, 2).map((item) => ({ ...item, disabled: true }))} />);
  expect(screen.queryByRole('tabpanel')).toBeNull();
  expect(document.activeElement?.getAttribute('tabindex')).toBe('-1');
  expect(document.activeElement?.getAttribute('role')).not.toBe('tab');
});

// ui-data-display/AC-8
test('structural changes steal no focus outside the tabs and an unknown default chooses nothing', () => {
  const { rerender } = render(
    <>
      <button type="button">Outside</button>
      <Tabs label="Case file" items={items} />
    </>,
  );
  const outside = screen.getByRole('button', { name: 'Outside' });
  outside.focus();
  rerender(
    <>
      <button type="button">Outside</button>
      <Tabs label="Case file" items={items.slice(1)} />
    </>,
  );
  expect(document.activeElement).toBe(outside);
  rerender(<Tabs key="invalid" label="Case file" items={items} defaultValue="missing" />);
  expect(screen.queryByRole('tabpanel')).toBeNull();
  expect(screen.getByRole('tab', { name: 'Overview' }).tabIndex).toBe(0);
});

// ui-data-display/AC-4
test('a controlled change from panel content focuses the new active tab despite an earlier roving target', () => {
  const onValueChange = vi.fn();
  const { rerender } = render(<Tabs label="Case file" items={items} value="__proto__" onValueChange={onValueChange} />);
  screen.getByRole('textbox', { name: 'Kept' }).focus();
  rerender(<Tabs label="Case file" items={items} value="constructor" onValueChange={onValueChange} />);
  expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Details' }));
  expect(onValueChange).not.toHaveBeenCalled();
});

// ui-data-display/AC-4
test('a panel with only hidden or unreachable input stays focusable itself', () => {
  const content = (
    <>
      <input type="hidden" />
      <input aria-label="Not reachable" tabIndex={-1} />
    </>
  );
  render(<Tabs label="Case file" items={[{ id: 'one', label: 'One', content }]} />);
  expect(screen.getByRole('tabpanel').tabIndex).toBe(0);
});
