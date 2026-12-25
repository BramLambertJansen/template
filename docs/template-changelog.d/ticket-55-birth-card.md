---
kind: added
---

- An app knows its kit (spec app-knows-its-kit, ticket 55 piece 1). Every release carries `.kit/owned.json`, the birth card: starter and kit repository, tag, commit, a hash over the whole release, a hash per kit file and the birth hash per app file. `.kit/classes.json` carries the class of every path and what an app may add to a merged file. Assembling needs `--tag` and `--commit`; `--trial` makes a tree without a tag, for tests and trials.
