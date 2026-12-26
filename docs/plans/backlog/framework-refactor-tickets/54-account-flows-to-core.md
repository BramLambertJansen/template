# 54: The other account flows to core

**What to build:** login, invitation, own account and the rest of account management also come from core.

**Blocked by:** 49, 53; from piece 3 on also PR 3 of 51

**Lands:** the owner (auth, core, permissions). Risk work (R-WORK-04): a separate tester

**Status:** plan agreed (owner, 25 December 2026). Pieces 1 (AC-35 to AC-38, #1773), 2 (AC-39 and AC-39a, #1772), 3 (AC-21, AC-22, AC-33 and AC-40 to AC-43, #1779) and 4 (AC-23, AC-24 and AC-45 to AC-56, #1798) are on main; piece 5 is built (AC-25, AC-44 and AC-57 to AC-73, #1806), the owner lands it. Piece 6 stands on top of it: its spec part is ready (AC-26 to AC-28, AC-31 and AC-74 to AC-93), and the build runs in the same PR. Piece 7 waits for piece 6

**Spec:** `docs/template/specs/account-module.md`, PR 2b to PR 7; what differs from it is under "Changes to the spec" below

**Source:** ST-17 in `docs/roadmap.md`; owner decision 22 December 2026 (D45); `../app-updates.md` §5

- [ ] One PR per flow: account actions (API only), invitation with its mail, own account with sessions and export, login with the second step, admin
      screens of ST-22 as far as they exist
- [ ] Per flow the same conditions as in 53
- [ ] In an assembled app no account route, screen or test is a seed file, except the files that the spec names under "What the app holds", such as the thin route files; a test on the classes
      proves it
- [ ] The starter docs and the golden path no longer point to app files of the account code as the example; the files feature takes that place
- [ ] The roadmap line of ST-17 is ticked with its proof
- [x] `scripts/kit/feiten-secties.mjs` finds the handler file of a moved account route without a list by hand (`inCore`)

## Pieces

Agreed with the owner on 25 December 2026. Each piece is one PR on route ultra that the owner lands, and starts with its own plan card. A move changes no behaviour, so pieces 1 and 2 stand apart.

| Piece | What | Blocked by | Done when |
|---|---|---|---|
| 1 | The browser loads the sign-in client (`src/core/web/lib/auth.ts`) only where it is needed: the screens that use it import it in their own chunk, sign-out loads it on demand (spec PR 2b) | nothing | AC-35 to AC-38; the entry stays within 175 kB and `/login` above the entry within 45; sign-out works; a failed sign-out, also when the chunk does not load, shows an error and keeps the session |
| 2 | `safeRedirect` compares whole path segments. Today it drops every return path that starts with the text of the login path, so with login `/in` also `/instellingen` (fails safe, not an open redirect) | nothing | such a path opens after sign-in; another origin and the login page itself, also with a query or a deeper segment, are still refused |
| 3 | Account actions, API only (spec PR 3) | ticket 51 PR 3 | AC-21, AC-22, AC-33 and AC-40 to AC-43; no live text names a file that moved; the box on `feiten-secties.mjs` above, otherwise it prints the wrong handler folder |
| 4 | Invitation and reset screen with the invitation mail (spec PR 4) | 3 | AC-23, AC-24 and AC-45 to AC-56; AC-22 and AC-33 for its error codes |
| 5 | Own account (spec PR 5); the server refuses an own account service (OV-5 of the spec) | 4 | AC-25, AC-44 and AC-57 to AC-73; AC-22 and AC-33 for its error codes |
| 6 | Login with the second step (spec PR 6) | 5, for the shared list of backup codes | AC-26 to AC-28, AC-31 and AC-74 to AC-93; AC-22 and AC-33 for its error codes |
| 7 | Closing: class test, docs, roadmap (spec PR 7) | 6 | AC-29 and what is left of the boxes above |

**Entry size.** Budget 190 kB, from piece 1 on 175. Measured on 25 December 2026 (a5cc972c) with the code of `test/ui/bundle-budget.test.ts` in a throwaway copy that puts the `/me` contracts and the options of all
account routes in the entry; an estimate, so each piece measures again:

| | Entry | `/login` above the entry (budget 45) |
|---|---|---|
| Today | 180.3 | 26.0 |
| After all moves | 181.6 | 25.9 |
| After all moves, with piece 1 | 169.4 | 38.7 |

### Changes to the spec

Each lands in the spec with the piece that needs it.

- Piece 3: no live text may name `src/api/routes/accounts.ts` after it (`git grep`: skills, rules, golden path, spec templates, `docs/operations/`, `starter/`), so this change moves here from PR 7. A text that uses
  it as the example goes to `src/api/routes/files.ts`; a text that says where account code lives gets the new path in `src/core/api/account/`. Piece 7 keeps the examples of the web part.
- Every piece: "Existing tests that change" is a sweep of 22 December 2026. Sweep again; pieces 4, 5 and 6 did.
- Piece 7: the overviews of ST-22 do not exist yet, so nothing moves there.

### Open decisions

- **Piece 1, sign-out after a deploy** ✅ settled (owner, 25 December 2026). An open tab can ask for a chunk that is gone, and the router reloads the page only for the chunk of a route, not for this import. The user stays signed in and the error says to reload the page; no automatic reload, no preloading.
- **Piece 1, the budget** ✅ settled (owner, 25 December 2026). `entry` in `src/web/bundle-budget.ts` goes to 175 in that PR. Not 172: a generated resource adds about 0.45 kB to the entry, so 172 is full at about four resources; 175 still turns red when the client comes back.
- **Pieces 4, 5 and 6.** A claude-security scan? Piece 4 ✅ yes (owner, 25 December 2026), piece 5 ✅ yes (owner, 26 December 2026), piece 6 ✅ yes (owner, 26 December 2026).
