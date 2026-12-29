import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { ThemeScope } from './theme-scope.tsx';

// Spec app-thema (AC-14): ThemeScope is only a wrapper with data-app-theme and display: contents (no box of its own).
afterEach(cleanup);

test('app-thema/AC-14: ThemeScope puts data-app-theme on a contents wrapper; without a theme no attribute', () => {
  const { rerender } = render(
    <ThemeScope theme="zacht">
      <p>content</p>
    </ThemeScope>,
  );
  const wrapper = screen.getByText('content').parentElement;
  expect([wrapper?.getAttribute('data-app-theme'), wrapper?.className]).toStrictEqual(['zacht', 'contents']);

  rerender(
    <ThemeScope theme={null}>
      <p>content</p>
    </ThemeScope>,
  );
  expect(screen.getByText('content').parentElement?.hasAttribute('data-app-theme')).toBe(false);
});
