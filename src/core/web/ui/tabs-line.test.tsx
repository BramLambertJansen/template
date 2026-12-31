import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { Tabs } from './tabs.tsx';

afterEach(cleanup);

// Spec tabs-and-row-actions: the sliding line takes its two speeds from the direction of travel, which CSS cannot know.
const items = [
  { id: 'first', label: 'First', content: 'One' },
  { id: 'second', label: 'Second', content: 'Two' },
  { id: 'third', label: 'Third', content: 'Three' },
];

const forward = () => screen.getByRole('tablist').getAttribute('data-forward');
const choose = (name: string) => fireEvent.click(screen.getByRole('tab', { name }));

test('tabs-and-row-actions/AC-12: a choice further on sets data-forward to true, one further back to false', () => {
  render(<Tabs label="Example" items={items} />);

  choose('Third');
  expect(forward()).toBe('true');
  choose('Second');
  expect(forward()).toBe('false');
  choose('Third');
  expect(forward()).toBe('true');
  choose('First');
  expect(forward()).toBe('false');
});

test('tabs-and-row-actions/AC-12: when the chosen tab goes, data-forward follows from the place it had', () => {
  const { rerender } = render(<Tabs label="Example" items={items} defaultValue="third" />);

  rerender(<Tabs label="Example" items={items.slice(0, 2)} defaultValue="third" />);
  expect(screen.getByRole('tab', { selected: true }).textContent).toBe('First');
  expect(forward()).toBe('false');
});

test('tabs-and-row-actions/AC-12: when tabs come in front of the chosen one, data-forward follows from its place now', () => {
  const added = ['x', 'y', 'z'].map((id) => ({ id, label: id, content: id }));
  const { rerender } = render(<Tabs label="Example" items={items} defaultValue="second" />);

  rerender(<Tabs label="Example" items={[...added, ...items]} defaultValue="second" />);
  choose('z');
  expect(forward()).toBe('false');
});

test('tabs-and-row-actions/AC-12: a value that the parent changes sets the direction too', () => {
  const view = (value: string) => <Tabs label="Example" items={items} value={value} onValueChange={() => undefined} />;
  const { rerender } = render(view('second'));

  rerender(view('third'));
  expect(forward()).toBe('true');
  // A render without another value keeps the direction.
  rerender(view('third'));
  expect(forward()).toBe('true');
  rerender(view('first'));
  expect(forward()).toBe('false');
  rerender(view('second'));
  expect(forward()).toBe('true');
});
