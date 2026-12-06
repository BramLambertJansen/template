---
soort: gewijzigd
---

- `gate:fast` now shows the hits of a shadow check (`schaduw: <naam>: <treffer>`, ADR 0106) under a green ratchet, as it
  does for `⚠ ` lines, so they are in the CI log and not only in the job summary (`scripts/kit/gate-fast.mjs`, spec
  `schaduwmodus`).
