---
soort: opgelost
---

- A list no longer answers 500 when the search text holds a NUL character or when a made-up cursor holds a NUL or a timestamp
  that Postgres refuses. The answer is now `VALIDATION` (spec `lijstpagina`, AC-25).

### Bij een update

- Does a list route of your app decode its cursor with `z.iso.datetime({ offset: true })`? Replace that with
  `listCursorTimestamp` from `#core/shared/cursor.ts`. Without it a made-up cursor in that list still gives a 500. A check of
  your own on a NUL in `q` can go.
