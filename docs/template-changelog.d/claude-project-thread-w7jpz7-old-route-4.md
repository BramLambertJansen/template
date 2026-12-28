---
soort: verwijderd
---

- The last tools of the old way to make an app are removed (spec `old-app-route-removed`, ADR 0133): `pnpm app:init` and
  `pnpm template:status` with `scripts/kit/app-init.mjs` and `scripts/kit/template-status.mjs`. `check-docs` no longer
  compares `docs/app.md` in the template with a fixed text; where `CLAUDE.md` imports the file, it still has to exist. An
  app from the starter has nothing to do.
