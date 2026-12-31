import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { Accordion } from './accordion.tsx';

afterEach(cleanup);

const items = [
  { id: 'general', title: 'General', content: 'General content' },
  { id: 'alerts', title: 'Notifications', content: 'Alert content' },
  { id: 'off', title: 'Unavailable', content: 'Not available', disabled: true },
];

// The name, the whole text and the icons of each heading button.
const headings = () =>
  screen.getAllByRole('button').map((button, index) => ({
    named: screen.getByRole('button', { name: items[index]?.title ?? '' }) === button,
    text: button.textContent,
    icons: button.querySelectorAll('svg').length,
    hidden: button.querySelectorAll('svg[aria-hidden="true"]').length,
  }));

const expected = items.map((item) => ({ named: true, text: item.title, icons: 1, hidden: 1 }));

test('tabs-and-row-actions/AC-17: each button has its title as whole name and text and one hidden icon, open or closed', () => {
  render(<Accordion items={items} defaultValue={['general']} />);
  expect(headings()).toStrictEqual(expected);

  fireEvent.click(screen.getByRole('button', { name: /^Notifications/ }));
  expect(screen.getByRole('button', { name: /^Notifications/ }).getAttribute('aria-expanded')).toBe('true');
  expect(headings()).toStrictEqual(expected);
});
