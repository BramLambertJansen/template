---
kind: added
---

- `pnpm kit:update template-v<x.y.z>` in an app made from the starter shows what an update to a newer kit release would do and every reason why it cannot, all at once. It fetches both releases from the starter repository, runs no code of a release before it has judged it, and writes nothing in the app (spec `kit-update`). It does not carry out the update yet.
