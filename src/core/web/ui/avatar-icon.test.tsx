import { cleanup, render, screen } from '@testing-library/react';
import { Beer } from 'lucide-react';
import { afterEach, expect, test } from 'vitest';
import { Avatar } from './avatar.tsx';

afterEach(cleanup);

test('trial-screen: an Avatar with an icon shows the icon in the colour of its kind instead of initials', () => {
  render(<Avatar name="Beer" icon={Beer} kind={2} />);
  const round = screen.getByRole('img', { name: 'Beer' });
  expect(round.textContent).toBe('');
  expect(round.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  expect(round.classList.contains('bg-chart-2')).toBe(true);
});

test('trial-screen: a decorative icon Avatar is hidden', () => {
  const view = render(<Avatar name="" icon={Beer} kind={1} decorative />);
  expect(screen.queryByRole('img')).toBeNull();
  expect(view.container.firstElementChild?.getAttribute('aria-hidden')).toBe('true');
});

test.each([
  { what: 'an icon without a kind', props: { icon: Beer } },
  { what: 'a kind without an icon', props: { kind: 1 as const } },
])('trial-screen: an Avatar refuses $what', ({ props }) => {
  expect(() => render(<Avatar name="Beer" {...props} />)).toThrow(/^Avatar /);
});
