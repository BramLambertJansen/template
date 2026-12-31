---
kind: changed
---

- The account list has page numbers (spec `docs/template/specs/page-buttons.md`): the answer of `GET /api/accounts`
  changed to `{ items, page, pageSize, total: { count, more } }`, it takes `page` and `limit`, and it refuses `cursor`.
  The screen shows the range and the page buttons in place of the status line and "Load more". With more than 10,000
  accounts found, the pages stop there: search or filter to reach the rest.

### When updating

- The answer of `GET /api/accounts` changed. Code of the app that calls it asks `page` instead of `cursor` and reads
  `total` instead of `nextCursor`.
- An app that overrides `accounts.more`, `accounts.shown` or `accounts.loading` removes those keys; the type check names
  them.
- A test of the app that answers `/api/accounts` with rows adds `page`, `pageSize` and `total`, or the screen fails on
  it. An answer without rows may stay.
- `accountsSearch.encodeCursor` and `accountsSearch.cursorKeys` no longer exist, without a replacement.
