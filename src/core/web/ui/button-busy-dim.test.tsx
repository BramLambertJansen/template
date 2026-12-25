import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { Button } from './button.tsx';

afterEach(cleanup);

// jsdom applies no stylesheet: read the opacity classes whose Tailwind variant matches the state of the button.
function dimming(button: HTMLElement): string[] {
  const applies: Record<string, boolean> = {
    disabled: button.hasAttribute('disabled'),
    'aria-disabled': button.getAttribute('aria-disabled') === 'true',
  };
  const opacity = [...button.classList].flatMap((name) => {
    const [variant = '', utility = ''] = name.split(':');
    return applies[variant] === true && utility.startsWith('opacity-') ? [utility] : [];
  });
  return [...new Set(opacity)];
}

test('A busy button is dimmed like a disabled one, and full again when it is done', () => {
  render(<Button disabled>Uit</Button>);
  const { rerender } = render(<Button busy>Opslaan</Button>);
  const button = screen.getByRole('button', { name: 'Opslaan' });
  expect(dimming(screen.getByRole('button', { name: 'Uit' }))).toStrictEqual(['opacity-50']);
  expect(dimming(button)).toStrictEqual(['opacity-50']);

  rerender(<Button busy={false}>Opslaan</Button>);

  expect(dimming(button)).toStrictEqual([]);
});
