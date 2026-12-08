// Bundle budget of this app, in kB gzip (test/ui/bundle-budget.test.ts in gate:fast). It applies per screen: what a
// browser loads for one route (the entry plus the chunks of that route), not the sum of all screens. A new screen gets
// its own chunk and so does not make the others grow. This file belongs to the app: raising a budget is allowed, with
// the reason in the PR. Measurement at introduction (2026-10-22, template with sideEffects): entry 151,1, heaviest
// route 225,3 (/admin/accounts), /design-system 248,9, /login above the entry 36,8, largest chunk 95,2, CSS 6,0. The
// budgets are that measurement plus about 25%; largest chunk and CSS are the budgets of the first introduction
// (2026-10-10).
export const bundleBudgetKb = {
  // What every screen loads, the login screen included.
  entry: 190,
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
