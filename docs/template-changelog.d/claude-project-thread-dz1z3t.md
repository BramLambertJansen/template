---
kind: removed
---

- The starter command `pnpm check:policies` is gone: it never checked anything and always passed. The check that every
  policy has a pgTAP test by name runs in `pnpm test:db` (`test/datapad/policies.int.test.ts`; spec
  `starter-hollow-scripts`). An existing app has nothing to do.
