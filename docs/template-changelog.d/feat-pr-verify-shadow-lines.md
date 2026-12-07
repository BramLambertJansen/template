---
soort: gewijzigd
---

- `pnpm pr:verify <nr>` now prints, after green CI, the shadow hits (`schaduw: <naam>: <treffer>`, ADR 0106) from the
  logs of the `gate:fast` parts on the PR head SHA, or why they are unknown; the exit code stays 0
  (`scripts/kit/pr-verify.mjs`, spec `schaduwmodus` AC-22).
