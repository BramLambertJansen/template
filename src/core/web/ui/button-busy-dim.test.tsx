import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { Button } from './button.tsx';

afterEach(cleanup);

// jsdom applies no stylesheet: read the classes whose Tailwind variant matches the state of the button.
function looks(button: HTMLElement): string[] {
  const applies: Record<string, boolean> = {
    disabled: button.hasAttribute('disabled'),
    'aria-disabled': button.getAttribute('aria-disabled') === 'true',
  };
  const active = [...button.classList].flatMap((name) => {
    const [variant = '', utility = '', deeper] = name.split(':');
    return deeper === undefined && applies[variant] === true ? [utility] : [];
  });
  return [...new Set(active)].filter((name) => name !== 'pointer-events-none').sort();
}

const FLAT = [
  'bg-none',
  'bg-secondary',
  'border-transparent',
  'inset-ring',
  'inset-ring-input',
  'text-muted-foreground',
];

test('A busy button looks like a disabled one, without lowered opacity, and normal again when it is done', () => {
  render(<Button disabled>Uit</Button>);
  const { rerender } = render(<Button busy>Save</Button>);
  const button = screen.getByRole('button', { name: 'Save' });
  expect(looks(screen.getByRole('button', { name: 'Uit' }))).toStrictEqual(FLAT);
  expect(looks(button)).toStrictEqual(FLAT);

  rerender(<Button busy={false}>Save</Button>);

  expect(looks(button)).toStrictEqual([]);
});
