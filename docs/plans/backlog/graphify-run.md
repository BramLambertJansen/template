# graphify, run once (ticket 30)

> **Report (23 December 2026).** One run under D20 (R-EXC-08). It feeds ticket 73 (a map of the code) and the cleanup candidates of
> `framework-refactor.md` §9. Nothing of the tool is in this repository.

## In short

graphify reads code into a graph of names and calls and answers questions from it. For "where is X?" it missed more than half of the
files we were after. Its other strength, who calls what, is real but no reason to ship it. **Choice: our own small map (ticket 73),
no graphify.** From graphify we take one idea: show with every file which files use it.

## How it ran

`graphifyy` 0.9.130 (the PyPI name that the project's own README gives), released 13 December, dependencies no newer than 16 December,
wheels only, in a throwaway environment. On a copy of `src`, `db`, `test`, `e2e`, `scripts` and `rails` at `13bfdf9`, without network, keys, hooks or
`graphify install`, with `--code-only`. The environment and the graph were not kept.

## As a map

Twelve searches (such as `upload`, `reset link`, `mail outbox`), with 31 files that should be in the answers. The list was drawn up
before the first scored run and by the maker of ticket 73, so it says something about this use and is no benchmark.

| | Expected files found | Average answer |
|---|---|---|
| `graphify query`, as it comes | 10 of 31 | 4.4 KB |
| `graphify query --no-tests` (23 files, tests left out) | 15 of 23 | 9.9 KB |
| our own map of ticket 73, the same day | 26 of 31 | 1.6 KB |

- **What our map misses.** Five files that hold the word only inside a function and not in a path or exported name, such as the upload route in `files.ts`. The
  first build found 24; then the base name of a test (`accounts.int.test.ts`) and tables in the snapshot were ranked better, for every search alike.
- **Why graphify misses.** It starts from the few names that fit best and walks on from there. `upload` ends in a test helper that is called
  `upload()`; the upload dialog, the API client and the route are not in the answer.
- **Staying up to date.** The graph is a stored file of 23 MB with its cache. The first run took 21 seconds, a refresh 7. Between refreshes it is
  behind, unless a hook rebuilds it. A map that is computed at each question has no such moment.
- **What an app would carry.** Python, about 30 packages and a tool with a new release every few days, next to a Node stack.
- **What it does better.** Calls between functions, across files (`callers`, `chain`). Our map shows users per file, not per function.

## The cleanup candidates

Only candidates with code are in the graph; 4, 7, 8, 9, 11, 12 and 14 to 19 are documents, settings or decisions, and 2 and 3 are done. "Used by" counts files
outside the candidate with an import, a call or another link to it.

| Rank | Candidate (§9) | What the graph shows |
|---|---|---|
| 1 | 10, tests that pin wording (`test/docs/`, 38 files) | nothing uses them, so removing one breaks no other file |
| 2 | 6, roadmap scripts (3 files) | used by 2 scripts (`feiten-secties.mjs`, `feiten-tekst.mjs`) and 6 tests |
| 3 | 1, English-conversion tooling (20 files) | used by 5 scripts and 41 tests; the word table `bilingual.mjs` with its loader apart from that by 41 files, among them the role gate, so it goes last |
| 4 | 5, app update channel (2 files) | used by 10 scripts and 8 tests: more tied in than two files suggest |
| 5 | 13, role-gate rules (4 files) | used by 5 files and 82 tests: the most expensive one to touch |

The rank is by how loose a part is, not by what it saves; the stages in §9 stay. **Dead parts:** 25 files have no user in the graph and all
are started from a command, a hook or a config, so there is no dead file to remove.

**Beyond `dependency-cruiser`:** calls per function, SQL tables, and scripts and tests in one picture. No measured gain, so nothing is adopted.

## The twelve searches

The answer should hold these files (tests are the paths under `test/`, `e2e/` and `db/tests/`; the `--no-tests` run leaves out `test/` and `e2e/`
and, by its path, `db/tests/`).

| Search | Expected files |
|---|---|
| `upload` | `src/web/features/files/upload-dialog.tsx`, `src/core/web/lib/api-client.ts`, `src/api/routes/files.ts` |
| `accounts` | `src/web/features/accounts/accounts-page.tsx`, `src/api/routes/accounts.ts`, `src/shared/contracts/accounts.ts`, `db/tests/accounts.sql`, `e2e/accounts.spec.ts`, `test/api/accounts.int.test.ts` |
| `reset link` | `src/web/features/accounts/reset-link-dialog.tsx`, `src/shared/contracts/accounts.ts`, `test/api/account-reset-link.int.test.ts` |
| `session policy` | `src/core/api/auth/session-policy.ts` |
| `rate limit` | `src/core/api/http/create-app.ts`, `test/api/rate-limit.int.test.ts` |
| `backup codes` | `src/web/features/account/backup-codes-section.tsx`, `test/auth/backup-codes.int.test.ts` |
| `export` | `src/web/features/account/export-section.tsx`, `src/shared/contracts/me.ts`, `src/api/privacy.ts` |
| `audit` | `src/core/shared/audit.ts`, `src/core/api/db/audit.ts` |
| `menu nav` | `src/web/lib/nav.ts` |
| `mail outbox` | `src/core/api/jobs/mail-job.ts`, `db/tests/mail_outbox.sql` |
| `invitation` | `src/web/features/invitation/invitation-page.tsx`, `src/core/api/auth/invitations.ts`, `src/api/mail/invitation.ts` |
| `delete account` | `src/web/features/accounts/delete-account-dialog.tsx`, `src/shared/contracts/accounts.ts`, `db/tests/delete_account.sql` |
