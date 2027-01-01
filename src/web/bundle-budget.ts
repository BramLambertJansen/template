// Bundle budget of this app, in kB gzip (test/ui/bundle-budget.test.ts in gate:fast). It applies per screen: what a
// browser loads for one route (the entry plus the chunks of that route), not the sum of all screens. A new screen gets
// its own chunk and so does not make the others grow. This file belongs to the app: raising a budget is allowed, with
// the reason in the PR. Measurement of 2026-12-26 (template, login from core, spec account-module): entry 171,8,
// heaviest route 251,2 (/account), /design-system 278,4, /login above the entry 38,8, largest chunk 65,8, CSS 7,8. The
// entry budget was lowered from 190 to 175 when sign-out started to load the sign-in client on demand (the entry was
// 180,7 while it held the client), so the client does not slip back in unnoticed. The other budgets are those of the
// first introductions (2026-10-10 and 2026-10-22). Raised from 175 to 178 on 2026-12-28: core ships its fixed texts in
// English and Dutch and the app picks one at run time (spec ui-language), 3,0 kB more (172,6 to 175,6). The sign-in client
// (about 8) still does not fit unnoticed. The texts of the template and the validation messages in both languages: 0,5 more
// (176,0 to 176,5). Raised from 178 to 180 with it, because a new app with one own list screen came to 178,1.
export const bundleBudgetKb = {
  // What every screen loads, the login screen included.
  entry: 180,
  // The heaviest ordinary screen: entry plus layout plus route.
  zwaarsteRoute: 285,
  // /design-system (admins only): the catalogue with all components, separate so it does not set the size. Raised from
  // 310 to 320 on 2027-01-01: Skeleton and sliding messages (spec loading-and-messages) brought it from 307,6 to 309,9,
  // and an app with one own screen to 312,0.
  catalogus: 320,
  // /login on top of the entry. Tight, so the barrel src/web/ui does not pull all components into every screen again
  // (without "sideEffects" in package.json that was about 72).
  loginBovenEntry: 45,
  grootsteChunk: 115,
  css: 15,
} as const;
