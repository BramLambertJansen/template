---
kind: changed
---

- The kit tests no longer lean on the app's home page, theme, texts or resource names (spec kit-and-app-parts, ticket 51). New: `e2e/kit-shell.spec.ts` checks the shell on `/design-system`. The kit specs in `e2e/` read `copy` and `errorTexts` in force, so `src/web/copy/errors.ts` is now an app file that the kit imports. The tests that need the template's theme stay in the template. `test/rails/new-resource*.test.ts` use resource names with the prefix `kit-probe-`. `test/setup/metrics-watch.test.ts` no longer fails in an app, which has no role gate, and `session-roles.test.ts` and `role-switcher-roles.test.tsx` hold when the app adds a role, and `e2e/compound-input-controls.spec.ts` when it sets a density. The golden path says how to write a create on a table with column grants.

### When updating

- `e2e/fixtures/app-thema-baseline.json`, `e2e/fixtures/app-thema/semantisch.css` and `e2e/fixtures/app-thema/button-radius.css` are no longer part of the kit and no kit spec reads them: delete them if the update left them.
- Keep `copy.designSystem`, `copy.schillen`, `copy.login`, `copy.totp`, `copy.menu.account`, `copy.account.title`, `errorTexts.FORBIDDEN` and `errorTexts.ALREADY_EXISTS`: the kit specs expect the text in force. Give `FORBIDDEN` other words than `INTERNAL_ERROR`.
- Do not name a resource of your own with the prefix `kit-probe-`: the generator tests of the kit use it.
