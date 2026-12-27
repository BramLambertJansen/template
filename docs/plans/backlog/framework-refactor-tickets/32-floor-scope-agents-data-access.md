# 32: Floor scope: agent boundaries and data access

**What to build:** two more floor outcomes in `.kit/floor.json`, each with the tests that prove it:
`agent-boundaries` (what an agent may do with `gh` and git, and the write rights per role) and `data-access` (how the
app talks to the server and the database). This changes the floor definition in §1 goal 3 and spec `floor-list` AC-1.

**Blocked by:** 08 (the floor list)

**Lands:** the owner (`.kit/**` is an owner path; the floor definition is an owner decision)

**Status:** done (#1621, #1623), except the eight-outcome exception. It can go now, in a PR of its own: on 27 December 2026 no
open PR has such a base, and the one old branch on GitHub (`docs/agent-framework-plan`) is from before the floor list itself

**Source:** owner question on PR #1525 (19 December 2026): agent rules and server/database communication belong in the
floor; chosen to do this after ticket 08, not inside it.

Candidate tests (check each title against the file when building; prefer a `test`/`it` title over a `describe` title):

- `agent-boundaries`, `gh` and git: `test/hooks/rolhek-gh-allowlist.test.ts`, `test/hooks/rolhek-label.test.ts` (no PR
  review or label), `test/hooks/rolhek-verse-main.test.ts`, `test/hooks/rolhek.test.ts` (no push to `main`, no force
  push, no hook skipping), `test/hooks/rolhek-git-config.test.ts` (no git config or alias), `test/hooks/authority-git.test.ts`
  (task mandate and evidence recheck).
- `agent-boundaries`, write rights per role: `test/hooks/rolhek-developer.test.ts`,
  `test/hooks/werkstraat-tester-rol.test.ts`, `test/hooks/rolhek-indirect-writes.test.ts`.
- `agent-boundaries`, no production data: an agent never reads production data or connects to a production database
  (owner, 19 December 2026). Today this holds only indirectly: no production secrets in the worktree (R-SEC-05, a
  convention without a check), the sandbox refuses `.env*` and `*secret*` (`test/rails/sandbox-settings.test.ts`), and
  the cloud network goes through an allowlist proxy (environment behaviour, `docs/ENVIRONMENT.md`, no test).
  `check-deployment-schema` would refuse a preview against the production database (ADR 0045 point 27), but it is
  decided, not yet built (ADR 0045, `docs/roadmap.md`). No rule or test refuses a production database URL or key that
  reaches an agent session. This needs a rule and a check (with a test), not only a list entry; the form is open (spec
  first).
- `data-access`: `test/rails/depcruise.test.ts` (depcruise rules `database-alleen-in-core-db` and `web-niet-naar-api`:
  database connections only in `src/core/api/db`, no import from `src/api` in the web app); the lint rule for R-WEB-03
  (`fetch(` only in the API client) and its test, to be found when building; `test/datapad/with-user.int.test.ts`
  (`withUser` sets the user per request, clean connections).

- [x] The owner accepts the two outcomes (names and order), and §1 goal 3 of the plan names them
- [x] Spec `floor-list` AC-1 lists ten outcomes; `FLOOR_OUTCOMES` and the tests follow
- [x] Each new outcome has at least one listed test with a specific title, and `test/rails/floor-list.test.ts` is green
- [x] A check, with tests on the floor list, keeps the database scripts away from every database that is not local or
  test (spec `production-database-guard`; what it does not stop is under Out of scope there)
- [ ] The eight-outcome exception for the base (spec `floor-gate` AC-8) is removed, once no open branch has a merge-base
      from before these two outcomes landed
