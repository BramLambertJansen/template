---
soort: gewijzigd
---

- The repository has a `LICENSE` (MIT) and a `SECURITY.md` that sends a report of a weakness to GitHub's private vulnerability reporting.
  `START-NIEUWE-APP.md` says that no real app starts yet.
- `dbmate` has one version: the image in `compose.yaml` goes from 2.36.0 to 2.39.0, like `mise.toml`. Renovate updates both in the group
  `dbmate`, and `test/scripts/renovate-config.test.ts` requires them to be equal.
