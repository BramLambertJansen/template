---
soort: opgelost
---

- A test run started without pnpm (such as `node_modules/.bin/vitest`) no longer empties `node_modules/.bin` of the checkout: `test/setup/git-env.ts` switches off the install that pnpm does before a command in a
  fixture. Is a checkout already damaged, then `node scripts/kit/worktree-install.mjs` repairs it in a worktree or the cloud, and
  `scripts/bootstrap.sh` in the main checkout.
