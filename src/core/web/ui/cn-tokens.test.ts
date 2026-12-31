import { expect, test } from 'vitest';
import { cn } from './cn.ts';

// Spec app-thema, part A: cn() knows the classes of the component tokens (styles/index.css), so a later class of the
// same property wins and a border width is not discarded as a border colour.
test.each([
  ['border-control border-input', 'border-control border-input'],
  ['rounded-button rounded-tabs', 'rounded-tabs'],
  ['px-button-x px-0', 'px-0'],
  // Part D: the image is not a background colour, and the border widths are not border colours.
  ['bg-primary bg-button-image', 'bg-primary bg-button-image'],
  ['border-dialog border-input', 'border-dialog border-input'],
  ['border-toast border-input', 'border-toast border-input'],
])('app-thema: cn(%s) gives %s', (input, expected) => {
  expect(cn(input)).toBe(expected);
});

// Part E: the two press classes and `scale-none` set the same property, so the last one wins.
const PRESS = 'motion-safe:active:press-button';
test.each(['motion-safe:active:press-button-icon', 'motion-safe:active:scale-none'])(
  'app-thema/AC-35: cn() keeps only %s after press-button with the same variants',
  (later) => {
    expect(cn(PRESS, later)).toBe(later);
  },
);

test('app-thema/AC-35: cn() keeps press-button next to a scale of other variants', () => {
  expect(cn(PRESS, 'aria-disabled:active:scale-100')).toBe(`${PRESS} aria-disabled:active:scale-100`);
});
