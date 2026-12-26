---
kind: changed
---

- The browser loads the sign-in client (`src/core/web/lib/auth.ts`, with `better-auth`) only where it is needed, no longer in the entry: the screens that use it take it in their own chunk and `useLogout` loads it on demand (spec account-module, PR 2b). When it does not load at sign-out, the new text `signOut.notLoaded` of `src/core/web/copy/account.ts` shows and the user stays signed in.
- `AccountWeb.auth` is gone, and so is the exported type `AuthApi` of the client.
- The entry budget of the template goes from 190 to 175 kB.

### When updating

- Own code that calls `account.auth()` no longer type-checks: import `auth` from `src/web/lib/auth.ts` in a screen with its own chunk, and use `useLogout` to sign out.
- The update turns red when an own layout or entry imports `src/web/lib/auth.ts` statically (`test/ui/bundle.test.ts`): use `useLogout` or a dynamic `import()`.
- The update can also turn red on `loginBovenEntry`: `/login` above the entry grows by about 13 kB, because the client is now in its own chunks. Measure it again with `test/ui/bundle-budget.test.ts` and raise the number in `src/web/bundle-budget.ts` with the reason in the PR, if needed.
- `src/web/bundle-budget.ts` belongs to the app, so its `entry` number stays as it is: lower it to 175 if the measured entry fits, so the client does not slip back in unnoticed.
