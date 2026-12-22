# 0096 — The pnpm store may come from a cache in CI; results never

Status: accepted

Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision
Revised: 2026-12-22: by [0122](0122-docs-only-ci-lane.md): point 3, R-CI-08 gets an exception for a docs-only PR

Changes [0076](0076-ci-in-delen.md) point 1 (only: "no cache") and the text of R-CI-08. Threshold: A4 (shape of the jobs
behind the mandatory checks in `.github/workflows/ci.yml`). Decision of the owner, 2026-11-18 (review finding E-7).

## Context

Every PR starts eleven jobs that run `pnpm install --frozen-lockfile` (three parts of `gate:fast`, four of `gate:slow`,
three of `check:new-resource` and `image`). Every job fetches all packages from the registry again. R-CI-08 said "no old
result or cache", and 0076 point 1 repeated "no cache". The aim of that rule is that a green check on this head SHA is
fully proven anew: no result, build or `node_modules` from an earlier run. A store with downloaded packages proves
nothing: pnpm checks every package against the integrity hash in `pnpm-lock.yaml`, and the installation, build and tests
simply run again.

## Decision

1. **The pnpm store may come from the GitHub cache** (`actions/cache`, on a full SHA like every action), with as key the
   operating system and the hash of `pnpm-lock.yaml`. Only the path of `pnpm store path` goes into the cache.
2. **Nothing else.** `node_modules`, build output, test results, the Playwright browsers and the stack stay fresh per
   run. A job never skips a step because something was in the cache; the installation stays `--frozen-lockfile`.
3. **R-CI-08 becomes:** full CI on every PR (except a docs-only PR, 0122), no reuse of an old result or build; only downloaded packages may come from a
   cache.

## Alternatives

- **Cache `node_modules`:** faster, but then the installation (with the scripts of packages) no longer runs in the run and
  the check proves less. Rejected.
- **Save only on `main` and only read on a PR** (`actions/cache/restore` and `save` separately): protects against a PR that
  fills the cache, but GitHub already shields the cache of a PR from `main` and from other PRs, and pnpm checks every
  package. Two extra steps per job for no gain.

## Consequences

- Less download time per job and less dependence on the availability of the registry; you read the gain from the
  duration of the step `pnpm install` before and after this change.
- The store grows across lockfile changes with `restore-keys`; GitHub cleans up caches after seven days without use and
  above the limit per repository. If it gets too big, `pnpm store prune` before saving is the next step.
- Accepted risk: a broken or poisoned cache. pnpm refuses a package with a different hash; then the job fails, and a new
  lockfile hash or deleting the cache in GitHub solves it.
