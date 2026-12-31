import { expect, test } from 'vitest';
import { oklchToHex } from './theme-color.ts';

// Spec app-thema, part E: a built app serves the tokens of its CSS with the lightness as a percentage and chroma without
// a leading zero; the section reads those.
test('app-thema/AC-63: a color as a build writes it is read like the source', () => {
  expect(oklchToHex('oklch(96% .005 262)')).toBe(oklchToHex('oklch(0.96 0.005 262)'));
  expect(oklchToHex('oklch(100% 0 0)')).toBe('#ffffff');
});
