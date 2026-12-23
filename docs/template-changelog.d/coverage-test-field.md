---
soort: gewijzigd
---

- An AC counts as built only when a test file from its own `Test:` field names its id; a sample string, comment or
  cross-reference in another test file no longer builds it. An AC without such a field is built by any test file, as before.
  `pnpm ratchet` also refuses a spec that a PR builds while it is still `proposed` (`docs:<spec>:proposed-built`), except a
  template spec in an app (spec `gebouwd-zonder-nummer/AC-31` to `AC-35`, lessons #1247 and #1138).

### Bij een update

- Nothing turns red by the update itself. If `node scripts/kit/feiten.mjs specs` now shows a spec of the app as `deels`, put
  the test file that names the id directly after its own `Test:` label in that AC (one path per label).
  If that spec names a roadmap id (`ST-<n>`), touch its line in `docs/roadmap.md` in the same PR, for example by adding the
  test path after the tick: `pnpm check:roadmap` sees the spec as fully built in that PR.
- A PR that adds the tests of a spec in `docs/specs/` also sets that spec to `status: approved`.
