import { expect, test } from 'vitest';
import { cn } from './cn.ts';

// Spec app-thema, part A: cn() knows the classes of the component tokens (styles/index.css), so a later class of the
// same property wins and a border width is not discarded as a border colour.
test.each([
  ['border-control border-input', 'border-control border-input'],
  ['rounded-button rounded-tabs', 'rounded-tabs'],
  ['px-button-x px-0', 'px-0'],
])('app-thema: cn(%s) geeft %s', (input, expected) => {
  expect(cn(input)).toBe(expected);
});
