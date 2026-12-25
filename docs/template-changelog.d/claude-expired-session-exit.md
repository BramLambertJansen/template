---
soort: opgelost
---

- An expired session leaves for the sign-in screen, also from a form with unsaved changes; before, the warning about those
  changes kept the form on screen (`leaveExpiredSession`, `src/web/lib/router.ts`). An app with its own `src/web/main.tsx`
  calls that function in `onUnauthenticated`.
