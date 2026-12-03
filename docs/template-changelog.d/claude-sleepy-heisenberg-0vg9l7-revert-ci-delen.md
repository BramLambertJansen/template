---
soort: gewijzigd
---

- CI runs `gate:slow` in four parts again: `test:db`, `ui:check 1/2`, `ui:check 2/2` and `check:snapshot` (spec
  `docs/template/specs/ci-in-delen.md`, withdrawal note; ADR 0076 point 4). The six-part split from earlier the same day
  is withdrawn because it did not shorten the PR wait. `DB_DEEL` no longer exists and `UI_DEEL` takes `1/2` or `2/2`
  again.

### Bij een update

- Reproduce a red `ui:check` part locally with `UI_DEEL=1/2` or `2/2`; `1/3`, `2/3`, `3/3` and `DB_DEEL` are gone.
