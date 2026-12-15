---
soort: toegevoegd
---

- Lint rail `rails/ac-sjabloon` (lesson #1285): a test or describe name built as a template literal that ends in
  `<ns>/AC-` before an expression (`` test(`${ns}/AC-${n}: …`) ``) is refused in every test file. The AC coverage
  (`rails/hooks/lib/ac-dekking.mjs`) reads `<ns>/AC-n` as a literal in the source, so such a name stayed green at run
  time while its AC silently stopped counting as covered. Write the full id in each test name.

### Bij een update

- An app test that builds its test names with `` `${ns}/AC-${n}` `` now fails lint: write the ids out as literals.
