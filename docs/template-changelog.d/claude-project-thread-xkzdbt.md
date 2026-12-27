---
soort: gewijzigd
---

- The secret scan runs on Betterleaks 2.0.3, in the pre-commit hook and in the job `secrets` (spec `ci-bewijs`, AC-4 and AC-11 to AC-18). The job now also
  scans what a merge commit adds, and the scan never sends a found secret to its provider, whatever the environment says.

### Bij een update

- Betterleaks 2.0.3 has new rules. Before you land the update, scan the whole history of the app once with it, on the branch of the update:
  `mise exec -- betterleaks git -c scripts/kit/betterleaks.toml --revision "HEAD" --include=merges --redact --no-banner --no-allow-signatures --validate=false --analyze=false --ignore-file=`.
  First check that the clone is whole: `git rev-parse --is-shallow-repository` says `false`; otherwise `git fetch --unshallow origin`, or the scan misses the old commits.
  A real secret: revoke it. A false report: do not land the update and report it as a kit lesson, because otherwise the job `secrets` on `main` stays red.
- After the update every machine needs the new version. The first commit installs it by itself; when that fails the pre-commit hook refuses the commit, until
  `mise install` or, in a cloud session, `bash scripts/cloud-setup.sh` has run.
- An own Renovate PR that moves only `betterleaks` to version 2 can be closed: without this update it turns every commit red.
