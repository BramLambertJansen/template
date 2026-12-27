---
kind: added
---

- Stay signed in on this device: a box on the sign-in screen gives a session without an idle time, up to the 7 days. Never for an admin role, and an app can switch it off (spec `stay-signed-in`, `src/core/api/auth/stay-signed-in.ts`). `GET /api/me` also gives `staySignedIn`; new migration `kit_stay_signed_in`.

### When updating

- Add `export const STAY_SIGNED_IN = true;` to `src/shared/account.ts`, or `false` to not offer it.
- Pass `staySignedIn: STAY_SIGNED_IN` to `runServer` in `src/api/server.ts` (without it the app does not compile) and to `createAccountWeb` in `src/web/lib/account.ts` (without it the box is not shown).
- Turning the switch off later signs out everyone who chose to stay signed in.
- Going back to an older version of the app: that one accepts a long session of someone who became an admin until its cleanup and the idle time end it.
