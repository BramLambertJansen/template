import { defaultParseSearch, defaultStringifySearch } from '@tanstack/react-router';
import { describe, expect, test } from 'vitest';
import { defineListSearch } from '../../shared/list-search.ts';

const search = defineListSearch({ sorts: ['nieuwste'], filters: {}, cursorKeys: { nieuwste: [1] } });

describe.each(['true', 'false'])('search term %s in a shared URL', (q) => {
  test('keeps the search term when the router reads it as a boolean', () => {
    const parsed = defaultParseSearch(`?q=${q}`);

    expect(parsed).toHaveProperty('q', q === 'true');
    expect(search.web.parse(parsed)).toStrictEqual({ q });
  });

  test('also keeps the search term in a URL made by the router', () => {
    const url = defaultStringifySearch({ q });

    expect(search.web.parse(defaultParseSearch(url))).toStrictEqual({ q });
  });

  test('the API accepts text and keeps refusing a boolean', () => {
    expect(search.api.parse({ q })).toStrictEqual({ q, sort: 'nieuwste' });
    expect(search.api.safeParse(defaultParseSearch(`?q=${q}`)).success).toBe(false);
  });
});

test.each(['null', '[]', '{}'])('invalid search value %s is still dropped', (q) => {
  expect(search.web.parse(defaultParseSearch(`?q=${encodeURIComponent(q)}`))).toStrictEqual({});
});
