---
soort: gewijzigd
---

- Three checks catch more. `pnpm ratchet` is now red when `select plan(n);` in `db/tests/*.sql` differs from the number of
  assertions; a file with a statement that it cannot count gives a notice (`scripts/kit/check-policies.mjs`, lesson
  #1100). It also refuses more invisible code points, such as tag characters and variation selectors
  (`scripts/kit/invisible-chars.mjs`, lesson #1367). The lint rule `rails/afwezigheid` also refuses a negative assertion
  with a named pattern or an optional chain, such as `expect(pattern.exec(text)?.[0]).toBeUndefined()`; use
  `expectAbsent` (`eslint.config.js`, lesson #1237).

### Bij een update

- `pnpm ratchet` and `pnpm lint` can be red in your own tests. Set the number in `select plan(n);` to the number of
  assertions. Write an invisible code point as an escape. Use `expectAbsent` for a negative assertion with a named pattern,
  also in a table test of that pattern; for a `match(name)` or `exec(name)` that is no regex, put the result in a variable
  first.
