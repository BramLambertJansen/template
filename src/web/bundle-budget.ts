// Bundle budget of this app, in kB gzip (test/ui/bundle-budget.test.ts in gate:fast). It applies per screen: what a
// browser loads for one route (the entry plus the chunks of that route), not the sum of all screens. A new screen gets
// its own chunk and so does not make the others grow. This file belongs to the app: raising a budget is allowed, with
// the reason in the PR. Measurement of 2026-12-26 (template, the own account from core, spec account-module): entry
// 172,2, heaviest route 251,6 (/account), /design-system 278,8, /login above the entry 38,6, largest chunk 65,8, CSS
// 7,8. The entry budget was lowered from 190 to 175 when sign-out started to load the sign-in client on demand (the
// entry was 180,7 while it held the client), so the client does not slip back in unnoticed. The other budgets are those
// of the first introductions (2026-10-10 and 2026-10-22).
export const bundleBudgetKb = {
  // What every screen loads, the login screen included.
  entry: 175,
  // The heaviest ordinary screen: entry plus layout plus route.
  zwaarsteRoute: 285,
  // /design-system (admins only): the catalogue with all components, separate so it does not set the size.
  catalogus: 310,
  // /login on top of the entry. Tight, so the barrel src/web/ui does not pull all components into every screen again
  // (without "sideEffects" in package.json that was about 72).
  loginBovenEntry: 45,
  grootsteChunk: 115,
  css: 15,
} as const;
