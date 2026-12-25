---
soort: gewijzigd
---

- The repository has a `LICENSE` (MIT) and a `SECURITY.md` that sends a report of a weakness to GitHub's private vulnerability reporting.
  The licence covers the template only: `pnpm app:init` removes the file from a new app (`scripts/kit/app-init.mjs`).
- `START-NIEUWE-APP.md` and `docs/nieuwe-app.md` say that no real app starts yet.
- `dbmate` has one version: the image in `compose.yaml` goes from 2.36.0 to 2.39.0, like `mise.toml`. `test/scripts/renovate-config.test.ts` requires
  them to be equal. A Renovate PR for `dbmate` changes only `mise.toml`, because ghcr.io gives no release date: set the new tag and digest of
  the image in that PR by hand.

### Bij een update

- The template now has a `LICENSE` file (MIT) that covers the template, not your app. Delete the file when the update brings it in, or
  replace it by the licence of your app. Someone other than the copyright holder of the template keeps the MIT notice for the template part.
