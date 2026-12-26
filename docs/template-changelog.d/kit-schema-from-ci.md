---
kind: added
---

- An app made from the starter can finish a PR with a migration without docker: `pnpm schema:from-ci` takes `db/schema.snapshot.sql` and `src/api/db/schema.ts` from the log of the red `check:snapshot` on the pushed commit and writes them (spec `kit-schema-from-ci`, ADR 0131, `starter/scripts/kit/schema-from-ci.mjs`). `check:snapshot` prints them there in CI, and the guard lets the bare command through, outside the sandbox. The green `check:snapshot` after the next push is the proof.
