import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { ActionRow } from './action-row.tsx';

afterEach(cleanup);

test('trial-screen: an ActionRow is one button that is pressed, with its count in its name', () => {
  const press = vi.fn();
  render(
    <ActionRow title="Lager" description="3 left" trailing="2.40" count={2} countLabel="2 chosen" onPress={press} />,
  );
  const row = screen.getByRole('button', { name: /^Lager\s*3 left\s*2\.40.*2 chosen$/ });
  fireEvent.click(row);
  expect(press).toHaveBeenCalledOnce();
  expect(row.getAttribute('type')).toBe('button');
});

test('trial-screen: without a count an ActionRow says nothing about one', () => {
  render(<ActionRow title="Lager" count={0} countLabel="0 chosen" onPress={() => undefined} />);
  expect(screen.getByRole('button').textContent).toBe('Lager');
});

test('trial-screen: an unavailable ActionRow stays reachable and does nothing on a press', () => {
  const press = vi.fn();
  render(<ActionRow title="Orange soda" description="Out" unavailable onPress={press} />);
  const row = screen.getByRole('button', { name: /^Orange soda/ });
  row.focus();
  fireEvent.click(row);
  expect(press).not.toHaveBeenCalled();
  expect(row.getAttribute('aria-disabled')).toBe('true');
  expect(row.hasAttribute('disabled')).toBe(false);
  expect(document.activeElement).toBe(row);
});

test.each([
  { what: 'a count without its words', count: 1 },
  { what: 'a count below 0', count: -1 },
  { what: 'half a count', count: 1.5 },
])('trial-screen: an ActionRow refuses $what', ({ count }) => {
  expect(() => render(<ActionRow title="Lager" count={count} onPress={() => undefined} />)).toThrow(/^ActionRow /);
});
