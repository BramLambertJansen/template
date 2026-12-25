import { defaultParseSearch, defaultStringifySearch } from '@tanstack/react-router';
import { expect, test } from 'vitest';
import { defineListSearch } from '../../shared/list-search.ts';

const search = defineListSearch({
  sorts: ['nieuwste', '0', '1', 'true', 'false'],
  filters: { jaar: ['2025', '2026'], actief: ['true', 'false'], groep: ['0', '1'] },
  cursorKeys: { nieuwste: [1], '0': [1], '1': [1], true: [1], false: [1] },
});

test.each([
  ['?sort=0', { sort: '0' }],
  ['?sort=1', { sort: '1' }],
  ['?sort=true', { sort: 'true' }],
  ['?sort=false', { sort: 'false' }],
  ['?jaar=2026&actief=false&groep=0', { jaar: '2026', actief: 'false', groep: '0' }],
  ['?jaar=2025&actief=true&groep=1', { jaar: '2025', actief: 'true', groep: '1' }],
])('a shared URL keeps valid enum values: %s', (url, expected) => {
  expect(search.web.parse(defaultParseSearch(url))).toStrictEqual(expected);
});

test.each([{ sort: 1 }, { jaar: 2026 }, { actief: false }, { groep: 0 }])(
  'the API keeps refusing real numbers and booleans: %j',
  (input) => {
    expect(search.api.safeParse(input).success).toBe(false);
  },
);

test.each(['?sort=2&jaar=2027&actief=0', '?sort=null&jaar=[]&actief={}'])(
  'invalid values still fall back: %s',
  (url) => {
    expect(search.web.parse(defaultParseSearch(url))).toStrictEqual({});
  },
);

test.each([
  { sort: 'false', jaar: '2026', actief: 'false', groep: '0' },
  { sort: '1', jaar: '2025', actief: 'true', groep: '1' },
])('URLs made by the router keep working: %j', (input) => {
  expect(search.web.parse(defaultParseSearch(defaultStringifySearch(input)))).toStrictEqual(input);
});
