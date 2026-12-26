---
kind: changed
---

- In an app `pnpm pr:merge` now leaves more PRs to the owner: one that touches a file of the kit (`.kit/owned.json` on `main`), the folders of the kit, `src/shared/roles.ts`, the registration of the account module or the security lists of the app (`test/security/app/`, `db/tests/app/`), also for an ordinary added row, and one that removes or renames a test. Without a readable `.kit/owned.json` on `main` it lands nothing (spec `app-landing-floor`, `scripts/kit/pr-merge.mjs`).

### When updating

- `.github/CODEOWNERS` is yours, so an update leaves it alone. Add a line with your account for `/.kit/`, `/src/core/`, `/scripts/kit/`, `/rails/`, `/db/init/`, `/src/shared/roles.ts`, `/src/shared/account.ts`, `/src/web/lib/account.ts`, `/test/security/app/` and `/db/tests/app/`. `pnpm pr:merge` refuses these paths without the lines too.
