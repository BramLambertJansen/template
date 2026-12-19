# 32: Floor scope: agent boundaries and data access

**What to build:** two more floor outcomes in `.kit/floor.json`, each with the tests that prove it:
`agent-boundaries` (what an agent may do with `gh` and git, and the write rights per role) and `data-access` (how the
app talks to the server and the database). This changes the floor definition in §1 goal 3 and spec `floor-list` AC-1.

**Blocked by:** 08 (the floor list)

**Lands:** the owner (`.kit/**` is an owner path; the floor definition is an owner decision)

**Status:** needs-owner-decision

**Source:** owner question on PR #1525 (19 December 2026): agent rules and server/database communication belong in the
floor; chosen to do this after ticket 08, not inside it.

Candidate tests (check each title against the file when building; prefer a `test`/`it` title over a `describe` title):

- `agent-boundaries`: `test/hooks/rolhek-gh-allowlist.test.ts`, `test/hooks/rolhek-label.test.ts`,
  `test/hooks/rolhek-git-config.test.ts`, `test/hooks/authority-git.test.ts` (no PR review or label, no push to `main`,
  no force push, no hook skipping); `test/hooks/rolhek-developer.test.ts`, `test/hooks/werkstraat-tester-rol.test.ts`,
  `test/hooks/rolhek-indirect-writes.test.ts` (write rights per role).
- `agent-boundaries`, no production data: an agent never reads production data or connects to a production database
  (owner, 19 December 2026). Today this holds only indirectly: no production secrets in the worktree (R-SEC-05,
  a convention), the sandbox refuses `.env*` and `*secret*` (`test/rails/sandbox-settings.test.ts`), the cloud network
  goes through the allowlist proxy, and `check-deployment-schema` refuses a preview against the production database
  (ADR 0045 point 27). No rule or test refuses a production database URL or key that reaches an agent session. This
  needs a rule and a check (with a test), not only a list entry; the form is open (spec first).
- `data-access`: `test/rails/depcruise.test.ts`, `test/rails/check-core-zones.test.ts` (database connections only in
  `src/core/api/db`, the web app only through `src/web/lib/api.ts`); `test/datapad/with-user.int.test.ts` (`withUser`
  sets the user per transaction).

- [ ] The owner accepts the two outcomes (names and order), and §1 goal 3 of the plan names them
- [ ] Spec `floor-list` AC-1 lists ten outcomes; `FLOOR_OUTCOMES` and the tests follow
- [ ] Each new outcome has at least one listed test with a specific title, and `test/rails/floor-list.test.ts` is green
- [ ] A check, with a test on the floor list, refuses an agent access to production data or a production database
