---
kind: added
---

- One call checks a screen: `checkScreen(name, shows)` (`e2e/support/screen-check.ts`, spec
  `docs/template/specs/screen-check.md`) looks at it at 320, 375, 768 and 1280 px, in light and dark and with text at
  200 %, and makes pictures of it. Every screen has an entry in `e2e/screens.ts` that opens it with data; `pnpm
  check:catalog` refuses a screen without one, `pnpm new:resource` prints it, and CI uploads the pictures as
  `screens-<n>`. `uxScreenshot` (`e2e/support/ux.ts`) is gone.
- With enlarged text a button now wraps its label and a paragraph breaks a word that is longer than its line
  (`src/core/web`). Both can also show in a narrow row at normal text.

### When updating

- The update adds `e2e/screens.ts` with the screens of the starter: remove the ones the app does not have and add one for
  each of its own. `pnpm check:catalog` names them and is a required check, so the whole update waits until every screen
  has its entry and passes.
- Replace `uxScreenshot` in own tests by `checkScreen`.
- A fault in a screen of the app is the app's to repair; one in `src/core` is reported to the kit with `pnpm issue:lesson`,
  and the update waits for that repair.
