import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { Tabs } from './tabs.tsx';

afterEach(cleanup);

// ui-data-display/AC-4
test('a parent change does not pull focus back after deliberately leaving the panel without a next focus target', () => {
  const items = [
    { id: 'first', label: 'First', content: <input aria-label="Input" /> },
    { id: 'second', label: 'Second', content: 'Second content' },
  ];
  const onValueChange = vi.fn();
  const { rerender } = render(<Tabs label="Case file" items={items} value="first" onValueChange={onValueChange} />);
  const input = screen.getByRole('textbox', { name: 'Input' });
  input.focus();
  input.blur();
  expect(document.activeElement).toBe(document.body);
  rerender(<Tabs label="Case file" items={items} value="second" onValueChange={onValueChange} />);
  expect(screen.getByRole('tab', { name: 'Second' }).getAttribute('aria-selected')).toBe('true');
  expect(document.activeElement).toBe(document.body);
  expect(onValueChange).not.toHaveBeenCalled();
});
