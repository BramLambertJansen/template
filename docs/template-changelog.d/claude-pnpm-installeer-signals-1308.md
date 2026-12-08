---
soort: opgelost
---

- `scripts/kit/pnpm-installeer.mjs`: a SIGINT, SIGTERM or SIGHUP that arrives before pnpm starts or right after it stops no
  longer leaves a `pnpm-setup-` directory behind; the signal handlers now cover the whole lifetime of the base directory
  (spec `pnpm-sandbox-installatie`, AC-9).
