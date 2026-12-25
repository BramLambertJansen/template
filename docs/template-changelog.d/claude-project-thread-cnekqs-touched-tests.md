---
kind: added
---

- `node scripts/kit/touched-tests.mjs` runs the unit tests that the changes of a branch import or name by path, plus the by-path tests of the
  pre-push, and names what it does not run: integration and e2e tests, and the whole suite for a file that steers every test.
