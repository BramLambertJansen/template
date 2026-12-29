import { expect, test } from 'vitest';

// semantische-tokens/AC-22 (3c), source test: TokenSwatch and TypeSample are only for the catalogue. Features, routes
// and the account module outside src/web/features/design-system do not use them; the catalogue does (otherwise the ban
// proves nothing, and the test fails on an assertion before the build).
// Sources as text via import.meta.glob (?raw), so the test needs no node:fs in the web zone.
const sources = import.meta.glob<string>(
  ['/src/web/features/**/*.{ts,tsx}', '/src/web/routes/**/*.{ts,tsx}', '/src/core/web/account/**/*.{ts,tsx}'],
  {
    query: '?raw',
    import: 'default',
    eager: true,
  },
);
const NAMES = /\b(TokenSwatch|TypeSample)\b/;
const isTest = (file: string) => /\.(test|spec)\.tsx?$/.test(file);
const inCatalogue = (file: string) => file.startsWith('/src/web/features/design-system/');
const files = Object.entries(sources).filter(([file]) => !isTest(file));

test('semantische-tokens/AC-22: TokenSwatch and TypeSample only in src/web/features/design-system, and they are there', () => {
  expect(
    files.some(([file]) => file.startsWith('/src/web/routes/')),
    'the source test reads routes',
  ).toBe(true);
  expect(
    files.some(([file]) => file.startsWith('/src/web/features/layout/')),
    'the source test reads features',
  ).toBe(true);
  expect(
    files.some(([file]) => file.startsWith('/src/core/web/account/')),
    'the source test reads the account module',
  ).toBe(true);
  const outside = files.filter(([file, text]) => !inCatalogue(file) && NAMES.test(text)).map(([file]) => file);
  expect(outside, 'use outside the catalog').toStrictEqual([]);
  const catalogue = files.filter(([file]) => inCatalogue(file)).map(([, text]) => text);
  expect(
    catalogue.some((text) => /<TokenSwatch\b/.test(text)),
    'TokenSwatch in the catalog',
  ).toBe(true);
  expect(
    catalogue.some((text) => /<TypeSample\b/.test(text)),
    'TypeSample in the catalog',
  ).toBe(true);
});
