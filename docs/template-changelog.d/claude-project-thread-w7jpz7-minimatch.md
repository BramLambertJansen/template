---
soort: opgelost
---

- `minimatch` (only through ESLint) goes from 11.0.10 to 11.0.25 for GHSA-p9q2-3w37-w9wr, with
  `@isaacs/nonrecursive-glob-match` 1.1.13 and `brace-expansion` 5.1.6, which it needs. The first two are younger than
  7 days, so their exact versions stand with a reason in `minimumReleaseAgeExclude` in `pnpm-workspace.yaml` (R-SEC-06);
  that exception goes once they are older than 7 days.

### Bij een update

- Is osv-scanner red on `minimatch` 11.0.10 (GHSA-p9q2-3w37-w9wr) in your app: run
  `pnpm update minimatch --depth 99 --lockfile-only` and commit `pnpm-lock.yaml`.
