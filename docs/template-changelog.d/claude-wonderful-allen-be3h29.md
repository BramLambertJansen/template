---
soort: opgelost
---

- A tab lets go of the previous user when someone else signs in through another tab, also an admin without two-step
  verification: it shows the sign-in screen without that user's data or path (`src/web/features/layout/app-layout.tsx`,
  `src/core/web/account/session.ts`, #1657).
- Messages disappear on another user and when the signed-in layout goes away, and an upload that ends after that shows
  none (`useToast().clear`, `src/core/web/ui/toast.tsx`).
- `AsyncView` keeps the notice of a failed next page or refresh while a new fetch runs
  (`src/core/web/ui/async-view.tsx`).
- A busy button is dimmed like a disabled one (`src/core/web/ui/button-recipe.ts`).
