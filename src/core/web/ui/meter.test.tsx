import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';
import { Meter } from './meter.tsx';

afterEach(cleanup);

const meter = () => screen.getByRole('meter', { name: 'Wheat beer' });
const told = () =>
  ['aria-valuemin', 'aria-valuemax', 'aria-valuenow', 'aria-valuetext'].map((name) => meter().getAttribute(name));

describe('trial-screen/AC-9: a meter tells name, value and maximum', () => {
  test.each([
    { what: 'a share', value: 18, words: '18 of 24', now: '18' },
    { what: 'nothing', value: 0, words: '0 of 24', now: '0' },
    { what: 'more than the maximum', value: 30, words: '30 of 24', now: '24' },
  ])('trial-screen/AC-9: $what', ({ value, words, now }) => {
    render(<Meter label="Wheat beer" value={value} max={24} valueText={words} />);
    expect(told()).toStrictEqual(['0', '24', now, words]);
    expect(screen.getByText(words)).toBeDefined();
  });

  test.each([
    { what: 'a maximum of 0', value: 1, max: 0 },
    { what: 'a maximum below 0', value: 1, max: -24 },
    { what: 'a maximum that is no number', value: 1, max: Number.NaN },
    { what: 'a value below 0', value: -1, max: 24 },
    { what: 'a value that is no number', value: Number.NaN, max: 24 },
  ])('trial-screen/AC-9: $what throws', ({ value, max }) => {
    expect(() => render(<Meter label="Wheat beer" value={value} max={max} valueText="words" />)).toThrow(/^Meter /);
  });

  test.each([
    { what: 'no name', label: ' ', words: '1 of 2' },
    { what: 'no words', label: 'Wheat beer', words: '' },
  ])('trial-screen/AC-9: $what throws', ({ label, words }) => {
    expect(() => render(<Meter label={label} value={1} max={2} valueText={words} />)).toThrow(/^Meter /);
  });
});
