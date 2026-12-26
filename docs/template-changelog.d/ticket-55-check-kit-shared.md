---
kind: added
---

- `check:kit` also compares the files that app and kit share (`package.json`, `pnpm-workspace.yaml`, `osv-scanner.toml`, `.github/ruleset.json`), the scripts that a required check, a git hook or the landing runs, and own configs that hide one of the kit (spec `check-kit-shared`). An app may add own packages, newer versions of the kit's, own scripts, entries in the lists for exceptions and own required checks. The starter runs its build tools by file and ships a `renovate.json` that leaves the tied versions to kit releases.
