---
kind: added
---

- Automatic sign-out on inactivity, with a warning 2 minutes before, after the idle time the app picks: from 5 minutes to 12
  hours, by default 12 hours as before (spec `idle-sign-out`; `src/core/web/account/idle-sign-out.tsx`, `IDLE_SIGN_OUT_SECONDS`
  in `src/shared/limits.ts`). After the end the screens and their data leave the browser. `Dialog` has a new option `closeLast`.

### When updating

- Add `export const IDLE_SIGN_OUT_SECONDS = 12 * 60 * 60;` to `src/shared/limits.ts` and pick the time of the app (from 300 up to
  and including 43200 seconds).
- Pass `sessionIdleSeconds: IDLE_SIGN_OUT_SECONDS` to `runServer` in `src/api/server.ts`; without that field the app does not
  compile.
- In `src/web/routes/_app.tsx` put `<IdleSignOut idleSeconds={IDLE_SIGN_OUT_SECONDS}>` around `AppLayout`, as a component with a
  name in `component:`.
- In `src/web/routes/login.tsx` let `beforeLoad` not look for a session with `sessie=verlopen`.
- An own way of signing in has to remove the key `app-last-input` from `localStorage` after success (`clearIdleKey`).
