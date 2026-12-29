---
soort: opgelost
---

- After a route change the focus goes to the title once. A focus lost after the first Tab or press no longer jumps back to it (`src/core/web/ui/shell-frame.tsx`).
- Scrollbars and date pickers of the browser follow the dark theme, and view transitions stop with reduced motion (`src/core/web/styles/index.css`).
- The footer with the version and the small avatar use `text-sm`. They named `text-xs`, which does not exist, so their text had the size of its parent.
- `test/ui/semantische-tokens.test.ts` now also refuses a text size without a token in `src/web`. Red after the update: use a size that exists, or define it in the `@theme` of the app.
- The lint rule `rails/klassen-kit` names the class it refuses instead of a placeholder.
