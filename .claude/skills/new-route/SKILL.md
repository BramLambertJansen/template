---
name: new-route
description: Add a new API route (contract, defineRoute, permission, tests) following the golden path. Only with an approved spec (ultra) or a reviewed brief (full).
---

# New route

Read [`.claude/repo.md`](../../repo.md), the repo file, first, together with your other first reads: it says what holds in this repository.

First: on ultra (also a new or widened permission) a spec with status `approved`, on full a brief; both reviewed, without an open blocking finding. Without that you build nothing.

Look up the permissions, error codes and contracts that exist ("Facts" in the repo file). A new resource starts with `pnpm new:resource <name> --roles <roles>` (main session only): contract, permissions and handlers that return 501. What it prints and does not write, the right role applies (`docs/gouden-pad.md`, "Start with `pnpm new:resource`"). Then, or for a single route, steps 4 to 7 of `docs/gouden-pad.md`, in this order:

1. **Errors first.** Write down every way this can go wrong before you write the contract: what the user did or what is down, the code, and what is then in the database. Each one is a test. A code of its own only when the user can do something about it. The rest stays `INTERNAL_ERROR`: catch nothing, and never answer a fault with an empty list or `null`.
2. **Permission and code.** Permission in `src/shared/permissions.ts` with a test per forbidden role; who lands that: "Landing" in the repo file. Error code in `src/shared/errors.ts`, with its text in `src/web/copy/errors.ts`.
3. **Contract** with zod and `.strict()` in `src/shared/contracts/<resource>.ts`, included in `src/shared/contracts/index.ts`.
4. **Tests before the handler**, in `test/api/<resource>.int.test.ts`: per forbidden role `FORBIDDEN`, an admin without MFA `MFA_REQUIRED`, invalid input `VALIDATION`, and every criterion. With a new or widened permission the tester writes them, otherwise the developer, in a new test file.
5. **Handler** with `defineRoute(contract, handler)` in `src/api/routes/<resource>.ts` (shape: `src/api/routes/accounts.ts`), included in `src/api/app.ts`. Use `ctx.actor` and `tx`; do not look up the user yourself and do not catch Postgres errors. An error to the outside is only `{ code, requestId }`. Then walk through the four points below.
6. **Proof while building.** `pnpm exec vitest run <file>`, `pnpm test:db` for the integration tests, and `pnpm typecheck`.

## With the handler

**Sent twice.** Say for every route that writes what a second, equal request does, also at the same moment. The database decides, not a `select` before the write: a unique constraint (`ALREADY_EXISTS`; on a table with an owner per row `owner_id` is in it, otherwise it gives away what others have), or an update that only fits the old state, as `completeFileRoute` in `src/api/routes/files.ts`. The test sends two requests at once, as `test/api/files.int.test.ts` does, not in `beginTestDb`: that is one transaction. Neither fits, and a second one costs money, stock or a message: stop and ask the owner. The kit has no key that recognizes a repeated request.

**One query, with an end.** The number of queries never grows with the number of rows: no `await tx` in a loop or a `.map`, but a join or one `where … in`. Every query that can return many rows has a `.limit()` with a number from `src/shared/limits.ts`, also for a list inside a detail answer. A page: `filesListRoute` in `src/api/routes/files.ts`.

**Someone else's row.** The suite in `test/security/` tries the id in the path: 0 rows under RLS is `NOT_FOUND`. It does not try an id in the body that points to another row. Select that row with `tx` first, and compare the owner when a policy shows more than the user's own rows: a foreign key also accepts a row of someone else.

**Work outside the database.** Work that must not get lost, such as removing a file, is a row in a queue table in the same transaction, and a job that does it and may do it twice. Shape: `app.file_deletions` with `src/api/jobs/files.ts`; the table: skill `migration`. `app.mail_outbox` holds only the account mails of the kit. A mail of the app itself, or writing to a partner, does not exist yet: stop and ask the owner.

## Sources

`backend-design`. Licences: `plugins/THIRD-PARTY-NOTICES.md`.
