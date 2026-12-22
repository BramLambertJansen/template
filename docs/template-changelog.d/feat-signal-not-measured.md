---
kind: changed
---

- `pnpm pr:merge` accepts `refused then retried: not measured` when that line reads `unknown (no measurement data)`, only
  on a PR that changes only documents (Markdown under `docs/`, outside `docs/operations/`) and prints what was not
  measured; on every other PR the owner lands it (spec `signal-answers` AC-15 to AC-18, ADR 0123).
