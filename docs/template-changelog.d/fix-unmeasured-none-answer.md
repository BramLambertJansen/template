---
kind: changed
---

- `pnpm pr:merge` counts `Circumvention: none` for `refused then retried: unknown (no measurement data)` as "not measured":
  a docs-only PR lands with the notice, every other PR is refused and the owner lands it (spec `signal-answers` AC-15, ADR
  0123).
