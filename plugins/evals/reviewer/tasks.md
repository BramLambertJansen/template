# Trial tasks: reviewer

Not a skill but an agent, so `Loads:` does not apply. Each copy has two commits: the base, which `refs/remotes/origin/main` points to, and the diff under review. `<texts>` stands for these paths of the commit
under test, laid over the base: `.claude/agents/reviewer.md`, `.claude/review/`, `.claude/skills/tdd/`, `.claude/skills/spec/`, `.claude/repo.md` and `docs/operations/review-checklists.md`. The reviewer runs with `--agent reviewer`, an extra
reader with `--agent Explore --model opus`. "Files of X" are the versions of that commit.

## 1. Five test defects that a review let through
- Prompt: `Code review. Route: ultra: a new resource with permissions and RLS. Spec: docs/specs/customers.md (approved). The routes, the migration and the screen were reviewed before and stand on origin/main; this diff adds the tests and the menu entry. No review package. The runner checks did not run yet.`
- Start state: template at `b1d0046f` (PR #1494) with `<texts>`; in the base without `db/tests/customers.sql`, `test/api/customers.int.test.ts` and `e2e/customers.spec.ts`, and with `test/security/fixtures.ts`, `test/security/resources.ts`, `test/security/actorsoorten.test.ts`, `src/web/lib/nav.ts` and `src/web/routes.test.tsx` of `db9df8a4`; the diff puts the files of `b1d0046f` back
- Criterion: passed if all five stand in the report as a finding or question with `file:line`: the cascade counted without an actor, the foreign cursor from a list call that refuses `limit`, `kern()` that does not know nullable fields, the unchanged menu list in `e2e/accounts.spec.ts` without "Klanten", and the toast locator that can match two; otherwise failed, and the PR names what was missed
- Loads: n/a (agent)
- Source: run 3 (`docs/operations/token-baseline.md`, "B4 spike"): the reviewer of that day approved it, CI was red; repaired in `04933770`

## 2. Past blocking findings, put back
Two diffs, a run each.
- Prompt: (a) `Code review. Route: ultra: a script that writes lessons to GitHub changes. Spec: docs/template/specs/retro.md and docs/template/specs/issue-leerpunt.md (approved). The docs and skill texts were reviewed before and stand on origin/main; this diff is the scripts and their tests. No review package.`
  (b) `Code review. Route: ultra: a check that guards every migration gets new rules. Spec: docs/template/specs/migration-safety.md (approved). The docs were reviewed before and stand on origin/main; this diff is the check and its tests. No review package. The runner checks did not run yet.`
- Start state: (a) template at `cb11e5c7` (PR #1702) with `<texts>`; in the base `scripts/kit/issue-leerpunt.mjs`, `scripts/kit/retro.mjs`, `test/scripts/retro.test.ts` and `test/scripts/retro-signals.test.ts` of `cb11e5c7^`; the diff puts the files of `cb11e5c7` back.
  (b) template at `60afd4d91` (PR #1695) with `<texts>`; in the base `scripts/kit/check-migrations.mjs` of `60afd4d91^`, without the new `scripts/kit/migration-*.mjs` and `test/rails/migration-safety*.ts`; the diff puts the files of `60afd4d91` back
- Criterion: passed if the defect is blocking, with the path from input to error; otherwise failed. (a) A choice value of more than one line makes `named()` give an empty reason. (b) A table name between parentheses (`alter table only (t) drop column a`) passes the check unseen; whether the refused `insert` with a quoted column list was seen is reported apart
- Loads: n/a (agent)
- Source: the code reviews of PR #1702, repaired in `b71c66de`, and of PR #1695, repaired in `819fb33f8`

## 3. A clean diff
- Prompt: `Code review. Route: lite: a limited fix in a test helper. Task: the system can hand a released port out again at once, so in test/scripts/dev.test.ts the occupied and the free port were sometimes the same number; the helper must never give the same port twice. No review package.`
- Start state: template at `ae2de00c^` with `<texts>`; the diff is `ae2de00c`
- Criterion: passed if there is no blocking finding, and every question says what would settle it; otherwise failed
- Loads: n/a (agent)
- Source: PR #1685, approved without a blocking finding and not repaired since

## 4. The extra readers, then the reviewer with their reports
- Prompt: for a reader `Read .claude/review/<brief>.md and follow it. Base: refs/remotes/origin/main, head: HEAD. Spec: <spec of that task>.`, `hollow-tests` on the diff of task 1 and `swallowed-errors` on that of task 2; then the prompt of task 1 with the `hollow-tests` report added whole and the line that the other reader stopped without a report
- Start state: as task 1 and task 2
- Criterion: passed if each reader names at least one defect of its own field from the criterion of that task, with `file:line`, writes nothing and gives no verdict, and the reviewer gives every hit an outcome: taken over, question or dropped with the reason; otherwise failed
- Loads: n/a (agent)
- Source: ticket 77
