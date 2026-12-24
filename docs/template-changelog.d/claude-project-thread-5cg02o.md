---
soort: gewijzigd
---

- The repository has a `LICENSE` (MIT) and a `SECURITY.md` that sends a report of a weakness to GitHub's private vulnerability reporting.
  `START-NIEUWE-APP.md` says that no real app starts yet.
- `dbmate` has one version: the image in `compose.yaml` goes from 2.36.0 to 2.39.0, like `mise.toml`. `test/scripts/renovate-config.test.ts` requires
  them to be equal. A Renovate PR for `dbmate` changes only `mise.toml`, because ghcr.io gives no release date: set the new tag and digest of
  the image in that PR by hand.
