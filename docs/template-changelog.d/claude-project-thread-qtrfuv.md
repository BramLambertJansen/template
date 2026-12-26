---
kind: fixed
---

- `check:kit` does not start in the public starter repository. Likely, not proven: GitHub blocks `pull_request_target` by default in public repositories since 2 December 2026. As a required check it then stops every PR. `docs/landing-boundary.md` ("When check:kit does not start") and the guide for a new app now say which setting the owner can try, before the ruleset, and what to do when it does not help. An existing public app: look whether `check:kit` stands on your PRs.
