import { describe, expect, test } from 'vitest';
import { cents } from '../../shared/money.ts';
import { createFormat } from './format.ts';

const format = createFormat('nl-NL');

test.each([
  { locale: 'en-GB', date: '6 December 2026', euro: '€1,234.50', yesterday: 'yesterday' },
  { locale: 'nl-NL', date: '6 december 2026', euro: '€\u00a01.234,50', yesterday: 'gisteren' },
])('ui-language/AC-4: createFormat($locale) formats in that locale, in EUR and Europe/Amsterdam', (expected) => {
  const own = createFormat(expected.locale);

  expect(own.date('2026-12-06T10:00:00Z')).toBe(expected.date);
  expect(own.cents(cents(123450))).toBe(expected.euro);
  expect(own.time('2026-12-06T10:00:00Z')).toBe('11:00');
  expect(own.dateTime('2026-12-06T10:00:00Z')).toContain('11:00');
  expect(own.relative('2026-12-05T10:00:00Z', new Date('2026-12-06T10:00:00Z'))).toBe(expected.yesterday);
});

describe('format (nl-NL, Europe/Amsterdam)', () => {
  test('datum en datum-tijd in de tijdzone van de gebruikers, ook over de datumgrens', () => {
    expect(format.date('2026-10-09T22:30:00Z')).toBe('10 oktober 2026');
    expect(format.dateTime('2026-01-15T08:05:00Z')).toBe('15 januari 2026 om 09:05');
  });

  // Intl puts a non-breaking space (U+00A0) after the euro sign: the amount never wraps.
  test('centen als euro, getallen met Nederlandse scheiding', () => {
    expect(format.cents(cents(123456))).toBe('€\u00a01.234,56');
    expect(format.cents(cents(-5))).toBe('€\u00a0-0,05');
    expect(format.number(1234567)).toBe('1.234.567');
  });

  test('een ongeldige tijd faalt hard in plaats van "Invalid Date" te tonen', () => {
    expect(() => format.date('gisteren')).toThrow("geen geldige ISO-tijd: 'gisteren'");
  });
});
