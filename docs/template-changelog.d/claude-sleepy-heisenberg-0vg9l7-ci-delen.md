---
soort: gewijzigd
---

- CI runs `gate:slow` in six parts instead of four (spec `docs/template/specs/ci-in-delen.md`, Werking 4; ADR 0076 point
  4): `test:db 1/2`, `test:db 2/2`, `ui:check 1/3`, `ui:check 2/3`, `ui:check 3/3` and `check:snapshot`. `UI_DEEL` now
  takes `1/3`, `2/3` or `3/3` (`playwright.config.ts`); the new `DB_DEEL` (`1/2` or `2/2`) passes `vitest --shard` to the
  int runner (`compose.yaml`), and `scripts/runner.sh` runs pgTAP only without `DB_DEEL` or with `1/2`. Without either
  variable everything runs, as before. The required check `gate:slow` keeps its name.

### Bij een update

- Read a red `test:db` or `ui:check` part in CI by its part name, and reproduce it locally with the same `DB_DEEL` or
  `UI_DEEL` value; `UI_DEEL=1/2` or `2/2` is no longer valid.
