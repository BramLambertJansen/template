---
soort: opgelost
---

- `pnpm db:generate --van-pr` failed with "The sha256 ... does not match the job log" because the Actions log interleaves stdout and
  stderr per line (a pnpm `[ELIFECYCLE]` line landed inside the printed snapshot). `scripts/check-snapshot.sh` now prints the
  generated files as numbered base64 lines and `scripts/kit/snapshot-van-ci.mjs` reads only those; the sha256 check is unchanged.
