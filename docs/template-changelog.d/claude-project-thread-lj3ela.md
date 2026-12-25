---
soort: toegevoegd
---

- Automatic sign-out on inactivity, with a warning 2 minutes before, after the idle time the app picks: from 5 minutes to 12
  hours, by default 12 hours as before (spec `idle-sign-out`; `src/core/web/account/idle-sign-out.tsx`, `IDLE_SIGN_OUT_SECONDS`
  in `src/shared/limits.ts`). After the end the screens and their data leave the browser. `Dialog` has a new option `closeLast`.

### Bij een update

- Voeg `export const IDLE_SIGN_OUT_SECONDS = 12 * 60 * 60;` toe aan `src/shared/limits.ts` en kies de tijd van de app (van 300
  tot en met 43200 seconden).
- Geef in `src/api/server.ts` `sessionIdleSeconds: IDLE_SIGN_OUT_SECONDS` mee aan `runServer`; zonder dat veld compileert de
  app niet.
- Zet in `src/web/routes/_app.tsx` `<IdleSignOut idleSeconds={IDLE_SIGN_OUT_SECONDS}>` om `AppLayout`, als een component met een
  naam in `component:`.
- Laat in `src/web/routes/login.tsx` `beforeLoad` niet naar een sessie kijken bij `sessie=verlopen`.
- Een eigen manier van inloggen moet na succes de sleutel `app-last-input` in `localStorage` verwijderen (`clearIdleKey`).
