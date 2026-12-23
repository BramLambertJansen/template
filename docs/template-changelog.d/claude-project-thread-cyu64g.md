---
soort: opgelost
---

- The port tests of `pnpm dev` no longer fail now and then: `vrijePoort()` in `test/scripts/nieuwe-app-kit.ts` never hands
  out the same port twice in one test file, so an occupied and a free port are always different.
