---
soort: opgelost
---

- Another window of the same browser notices a sign-out or sign-in at once, also while it stays visible, and drops the
  data of the previous user (spec `idle-sign-out`, `src/core/web/account/other-window.ts`, #1657).

### Bij een update

- An app with an own way of signing in or out removes the key `app-last-input` after it succeeds, with `clearIdleKey`
  from `src/core/web/lib/idle-clock.ts`; without that the other windows only notice on return to the tab or at their next
  activity report.
