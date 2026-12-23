# 41: Starter proof

**What to build:** a freshly assembled starter runs in a repository of its own, with its own CI, database tests, e2e and
security suite green. No agent run is needed, so it can go alongside 28.

**Blocked by:** None. **Blocks 42.** The freeze of D15 ended when D1 landed; this ticket only repairs, F2 builds

**Lands:** the owner (`.kit/**`, `starter/**`); the proof runs in the existing `BramLambertJansen/app-starter` (D46)

**Status:** done (#1643, and PR 3 in `app-starter`); the result is in `../split-inventory.md` §6

**Source:** P5, `../split-inventory.md` §6; review of 22 December 2026 (code reading, no starter was assembled)

- [x] First look at what stands in `app-starter` since 17 December: the history holds nothing private, and what of it can stay
- [x] `pnpm dev` works: `scripts/dev.mjs` calls `scripts/db-migrate.sh`, which does not ship; it joins the manifest
      together with `scripts/db/migrate.mjs` and its test (spec `production-database-guard`). A test covers every
      script path that a shipped script or `starter/package.json` starts
- [x] CI installs bubblewrap as the template does; without it `test:unit` probably fails
- [x] CI builds the production bundle and checks the image; `osv-scanner` is a required check; a test compares the ruleset
      with all starter workflows. What stays out on purpose is in `../split-inventory.md` with its reason
- [x] A setup step installs the git hooks, and `docs/app.md` exists as an outline
- [x] Red parts of the first CI run fixed; the result and the date recorded in `../split-inventory.md` §6

Not here: the workflow versions at assembly (#1609), the landing floor of an app and `kit:update` (F2, ticket 47).
