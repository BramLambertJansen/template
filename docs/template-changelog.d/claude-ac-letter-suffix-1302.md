---
soort: opgelost
---

- An AC id may carry one lowercase letter suffix (`<ns>/AC-5b`): AC coverage, `feiten specs`, `ac-toets`, `check-docs`,
  `ac-tekst` and the English-conversion tools read it as one id, sorted after `AC-5` and before `AC-6`. Before, such an
  AC was invisible to coverage. One shared fragment in `rails/hooks/lib/ac-id.mjs` (spec
  `gebouwd-zonder-nummer/AC-30`).

### Bij een update

- An approved spec of the app with an AC item `<ns>/AC-<n><letter>` now counts that AC: without a test that names it
  as a whole word the spec drops from `gebouwd` to `deels`. Run `node scripts/kit/feiten.mjs specs` and add the test
  or withdraw the AC.
