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

test('semantische-tokens/AC-22: TokenSwatch en TypeSample alleen in src/web/features/design-system, en daar wel', () => {
  expect(
    files.some(([file]) => file.startsWith('/src/web/routes/')),
    'de brontest leest routes',
  ).toBe(true);
  expect(
    files.some(([file]) => file.startsWith('/src/web/features/layout/')),
    'de brontest leest features',
  ).toBe(true);
  expect(
    files.some(([file]) => file.startsWith('/src/core/web/account/')),
    'de brontest leest de accountmodule',
  ).toBe(true);
  const outside = files.filter(([file, text]) => !inCatalogue(file) && NAMES.test(text)).map(([file]) => file);
  expect(outside, 'gebruik buiten de catalogus').toStrictEqual([]);
  const catalogue = files.filter(([file]) => inCatalogue(file)).map(([, text]) => text);
  expect(
    catalogue.some((text) => /<TokenSwatch\b/.test(text)),
    'TokenSwatch in de catalogus',
  ).toBe(true);
  expect(
    catalogue.some((text) => /<TypeSample\b/.test(text)),
    'TypeSample in de catalogus',
  ).toBe(true);
});
