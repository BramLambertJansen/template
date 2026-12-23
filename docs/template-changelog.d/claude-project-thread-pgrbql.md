---
kind: changed
---

- An assembled starter runs on its own: `pnpm dev` finds its migration script, `scripts/bootstrap.sh` installs the toolchain,
  packages and git hooks, and the CI also checks the format, the production bundle, the image and known vulnerabilities
  (`starter/`, `.kit/starter.json`, `test/scripts/starter-started-scripts.test.ts`).
