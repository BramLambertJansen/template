---
status: approved # #796
namespace: agent-samenvoegen
---

# The agent works under the owner account; the merge script decides on the path table

## Goal

Work reaches `main` without manual work by the owner: the agent works under the owner's account, the merge script merges
a PR without an owner path when the checks are green, and the owner merges a PR with an owner path with one click
(ADR 0093). Besides the path table the script looks at one piece of content: a changed status line of a spec is always
an owner decision (AC-12, decision B1).

## Roles and who sees what

- **Owner:** merges a PR with an owner path on GitHub (browser or phone). Gives approval in the question prompt for
  the ruleset script; runs no terminal commands for this topic.
- **Main session:** opens the PR under the owner's account, waits for CI (`pnpm pr:verify <nr> --watch`) and then runs
  `pnpm pr:merge <nr>`. Runs `scripts/github-ruleset.sh` only after the owner's approval in the question prompt.
- **Subagents:** no push, PR or merge (unchanged, R-ROLE-12).
- **GitHub:** the ruleset on `main` requires a PR and green required checks, for everyone, without bypass. GitHub no longer
  distinguishes between a free path and an owner path; the merge script does that (safety net, not a boundary).

## Data changes (with grants)

n/a — no database and no migration; only documentation, checks and `.claude/settings.json`.

## Routes and error codes

n/a — no API route.

## Integration

n/a — no external service; `gh api` is an existing tool of the agent.

## Copy the shape of

- `scripts/kit/pr-merge.mjs` — pure functions that return reasons, an `Api` function as a parameter, every call caught,
  one write action at the end.
- `test/scripts/pr-merge.test.ts` — unit tests with a fake API per endpoint.

## Reuse and UX

No UI. Output in Dutch, as now: on success the existing closing lines (`slotRegels`: the message and the
sample line), on a reason exit 1 with `No merge (ADR 0069):` and one line per reason. Reuse: `padNiveau`,
`samengevoegd`, `afgeleid` and `globMatch` from `rails/hooks/lib/padtabel.mjs`; `prRedenen`, `checkRedenen`, `mainRedenen`,
`alle` and `bestandOp` in the merge script stay.

## Acceptance criteria

- **agent-samenvoegen/AC-1** — Path check, template: given a path table whose `onderhoud.repository` equals the
  repository, a path is protected if its decision is not `agent` (`src/web/x.tsx` (example) and `docs/x.md`
  (example) free; `docs/roadmap.md`, `src/x.test.ts` (example), `scripts/x.mjs` (example), `package.json` and a path
  without a matching glob protected). Test: `test/scripts/pr-merge-samenvoegen.test.ts`
- **agent-samenvoegen/AC-2** — Path check, app: given a path table without `onderhoud` or with another repository, a
  path is protected only if its decision is `besluit-pr`, its write level is `voorReview` or `altijdVragen`, a glob from
  `migraties` matches, or it falls under `src/core/` or `docs/template/`. Free: `src/x.test.ts` (example),
  `test/x.test.ts` (example), `docs/roadmap.md`, `docs/specs/x.md` (example), `src/api/app.ts`, `deploy/x/y.ts` (example) and
  `src/web/x.tsx` (example). Protected: `.github/workflows/x.yml` (example), `package.json`, `scripts/x.mjs` (example),
  `AGENTS.md`, `eslint.config.js`, `.claude/agents/x.md` (example), `docs/adr/0001-x.md` (example),
  `db/migrations/1_x.sql` (example), `src/core/api/auth/x.ts` (example), `src/core/web/x.tsx` (example) and
  `docs/template/adr/x.md` (example).
  Rows from `.claude/gates.app.json` on `main` count with strictest-wins: a row with `besluit-pr` or write
  `voorReview` makes the path protected, a row with only `eigenaar` or `gate` does not. Test: `test/scripts/pr-merge-samenvoegen.test.ts`
- **agent-samenvoegen/AC-3** — The merge script reads the files of the PR via `repos/<repo>/pulls/<nr>/files` (all
  pages) and checks, for each file, `filename` and, if present, `previous_filename` against the path table at the head of
  `main` (`.claude/gates.json`, in an app merged with `.claude/gates.app.json`). If one of them touches a protected path, the
  reason is `touches a protected path (<hoogstens vijf paden>[, and <n> more]): the owner lands it` and no
  write action follows. An unreadable list, more than ten pages, a file without `filename`, or an unreadable path table on
  `main` (also a `gates.app.json` that exists but is not valid JSON) gives the reason
  `the files of the PR or the path table on main cannot be read: the owner lands it`. A `gates.app.json` that does not
  exist (404) counts as empty. Test: `test/scripts/pr-merge-samenvoegen.test.ts`
- **agent-samenvoegen/AC-4** — Merging: without a reason from the mode (`merge` is `niet-kritiek`; another mode still
  stops first), `prRedenen`, the path check, `checkRedenen` and `mainRedenen`, the script merges with squash and the
  head SHA as a condition, and prints the existing closing lines. Every reason means no write action. The boundary check
  of templateregime/AC-14 no longer exists: `grensRedenen` and the four `REDEN_` texts are gone, and a repository without a
  ruleset, with a bypass or with errors in `CODEOWNERS` gives no reason there. Test: `test/scripts/pr-merge-samenvoegen.test.ts`
- **agent-samenvoegen/AC-5** — Ruleset script: the payload has `require_code_owner_review` equal to `false` and an empty
  `bypass_actors`; the option `--bypass-beheerder` no longer exists (exit 2 with the usage line); the other rules and the
  message for a private repo without a paid plan are unchanged. The check for errors in `CODEOWNERS` after setting
  is dropped. Test: `test/scripts/github-ruleset-templateregime.test.ts`
- **agent-samenvoegen/AC-6** — Gone are `scripts/kit/agent-token.mjs` (withdrawn),
  `test/scripts/agent-token.test.ts` (withdrawn) and `test/scripts/merge-ruleset.test.ts` (withdrawn); the tests of AC-3 and AC-4 replace the last one. The spec of the
  token script is deleted; in the spec `templateregime`, templateregime/AC-1, -6 and -14 and the part of templateregime/AC-7 about the
  content check are marked as withdrawn by ADR 0093. Owner approval for deleting those tests via this spec
  (R-TEST-02). Test: `test/scripts/pr-merge-samenvoegen.test.ts`
- **agent-samenvoegen/AC-7** — Withdrawn by ADR 0100 (process evidence is not an acceptance criterion). Was: Evidence after the merge, in the first PR after it without a protected path: the main session opens it under
  the owner's account and merges it on green checks with `pnpm pr:merge`; the output is in the thread. And on
  a PR with a protected path the script refuses with the reason from AC-3; that output is in that PR. Beforehand the
  main session closes trial PR #795 without merging.
- **agent-samenvoegen/AC-8** — `pnpm pr:merge <nr>`
  (`scripts/kit/pr-merge.mjs`) reads the mode and head of `main` via REST (`GET …/branches/main`,
  `GET …/contents/.claude/gates.json?ref=<sha>`), not from the local `origin/main`; missing or unreadable counts as
  `"eigenaar"`. `requiredChecks` comes from `.claude/decisions.json` at the same main SHA. A reason, each on its own line, and
  exit 1 without a write action: mode not `niet-kritiek`; PR closed, draft, base not `main`, a fork, head not equal to the
  local HEAD; a required check on the head is missing, is not `success` or comes from another app; the last result at
  the head of `main` is not `success`, is still running or is missing. An invalid argument (empty, `0`, two numbers, `7;x`, `abc`)
  gives `Usage: pnpm pr:merge <nummer>`. Merging only via `PUT /repos/{repo}/pulls/{nr}/merge` with
  `merge_method=squash` and `sha=<head-SHA>`; REST only. Evidence now: `test/scripts/pr-merge.test.ts:73`. Test: `test/scripts/pr-merge.test.ts`
- **agent-samenvoegen/AC-9** — The role gate refuses, for every
  role, `gh pr merge`, `gh api …/merge` and auto-merge, and gives only the main session in the repo root `allow` for exactly
  `pnpm pr:merge <nr>` (`<nr>` digits), if `trustedMerge` is true: mode `niet-kritiek` in the anchor and `MERGE_FILES`
  (`HOST_FILES` from `rails/hooks/lib/runner-authority.mjs` plus `rails`) locally and committed equal to the anchor, without a
  planted `gh`, `git` or `node` (also `.exe`) in `node_modules/.bin`; otherwise `deny` with the reason. Every other form
  (`node scripts/kit/pr-merge.mjs`, `pnpm run pr:merge`, a wrapper, a glob, an extra argument) and every subagent:
  `deny`. Reading the script with `cat`, `head`, `tail`, `grep`, `wc`, `ls`, `diff`, `stat` or git `log`, `show`, `diff`,
  `blame`, `ls-files`, `grep` stays free. `.claude/settings.json` keeps `deny` for `Bash(gh pr merge*)`,
  among others `Bash(gh api */merge*)`, `Bash(gh api */auto*merge*)` and `Bash(gh api *mergePullRequest*)` (agent-recepten/AC-9),
  `ask` for `Bash(pnpm pr:merge *)`, `pnpm pr:merge *` in `sandbox.excludedCommands`, and no `allow` rule with
  `pr:merge`. Test: `test/hooks/rolhek-pr-merge.test.ts`.
- **agent-samenvoegen/AC-10** — An external
  review service is not a condition: `beoordeelMerge` reads no reactions, check suites, reviews, inline comments or
  branch PRs, and a 👀 or a summary (also with open points) from a review bot gives no reason. `slotRegels(nummer,
  head)` gives exactly two lines: the closing line and `Report this merge as a sample (ADR 0069 point 5).` (`STEEKPROEF`). Evidence
  now: `test/scripts/pr-merge-omvang-steekproef.test.ts:93`. Test: `test/scripts/pr-merge-omvang-steekproef.test.ts`
- **agent-samenvoegen/AC-11** — No external
  review service in the active workflow: `git grep --untracked -I -i -n <naam van de dienst>` over `scripts`, `.claude`,
  `README.md`, `docs/operations`, `test`, `src`, `rails`, `db`, `e2e`, `.github`, `package.json`, `AGENTS.md`, `CLAUDE.md`,
  `docs/framework.md` and `docs/dod.md`, without `test/rails/fixtures`, gives only the docs test itself and, in
  `test/scripts/pr-merge-omvang-steekproef.test.ts`, the lines that rebuild the bot name or the marker. Evidence now:
  `test/docs/geen-externe-review-docs.test.ts:76` and `:104`. Test: `test/docs/geen-externe-review-docs.test.ts`
- **agent-samenvoegen/AC-12** — Spec status stays an owner decision (decision B1, 2026-12-01): a path is a spec path if
  it falls under `docs/specs/` or `docs/template/specs/` and ends in `.md`. A file from `pulls/<nr>/files` touches the
  status line of a spec (`specStatusGeraakt(item)` is `true`) if:
  (a) `filename` or `previous_filename` is a spec path and its `patch` has an added or removed line that, directly
  after the `+` or `-`, starts with `status:` (the header lines `+++` and `---` do not count; a change of only the
  comment `# #<PR>` on that line counts too);
  (b) `filename` or `previous_filename` is a spec path, `patch` is not text (missing or `null`: too large or binary) and
  `changes` is not the number 0 (missing or another type counts as touched);
  (c) `previous_filename` exists and exactly one of `filename` and `previous_filename` is a spec path (a spec enters the folder
  or leaves it, also with `changes` 0 and `status` `renamed` or `copied`).
  A renamed spec within the spec folders without a change (`changes` 0, no `patch`) does not touch it. Every status counts
  equally, also back to `voorstel` and `gebouwd` to `goedgekeurd` (R-WORK-08). If one of them touches the status line, the
  reason is `changes the status line of a spec (<hoogstens vijf paden>[, and <n> more]): the owner lands it`, with per
  file `filename`, deduplicated in the order of the list, and no write action follows. The check applies in the template
  and in an app, next to the path check of AC-3 and from the same file list (read once); in the template a spec is
  already an owner path, so there only a second reason is added. An unreadable list gives only the reason of AC-3.
  `specStatusGeraakt` is in `scripts/kit/merge-door.mjs`, which imports only built-in Node modules and
  `rails/hooks/lib/padtabel.mjs` (so that `feiten.mjs pad` also works without the toolchain). Test:
  `test/scripts/merge-specstatus.test.ts`. (Temporary exception, owner decision 2026-12-17: before 2027-01-01 00:00 UTC
  `pnpm pr:merge` does not refuse on this AC or on an owner path; AC-14 and AC-15 still refuse; see
  `docs/operations/agent-doorloop.md`, "Temporary exception".)
- **agent-samenvoegen/AC-13** — Who merges, per path: `node scripts/kit/feiten.mjs pad <pad>` appends to the existing line
  `, merge eigenaar` or `, merge hoofdsessie`, using the same function as the merge script (`beschermdPad`, moved to
  `scripts/kit/merge-door.mjs`; the merge script still exports it). Everything comes from the path table in the worktree
  (merged with the app file): with `onderhoud` the template (the repository from `onderhoud`), without it an app. If
  `merge` there is not `niet-kritiek` (also when missing), it is always `, merge eigenaar (modus)`. For a spec path that the
  main session would otherwise merge, ` (status line of a spec: eigenaar)` follows. Examples with mode `niet-kritiek`,
  template: `src/web/x.tsx` (example) `merge hoofdsessie`, `src/shared/permissions.ts` `merge eigenaar`; app:
  `docs/specs/x.md` (example) `merge hoofdsessie (status line of a spec: eigenaar)`, `src/api/app.ts` and
  `payments/x.ts` (example) `merge hoofdsessie`, `src/core/x.ts` (example) and `db/migrations/1_x.sql` (example)
  `merge eigenaar`. The level reads nothing from GitHub; the merge script on `main` stays leading. Test:
  `test/scripts/feiten-pad-merge.test.ts`
- **agent-samenvoegen/AC-14** — Hard refusals (ticket 09, P11): `hardeRedenen(bestanden, vloer)` (an optional third argument leaves the skill
  texts of spec land-own-skills out of reason (c) only) in
  `scripts/kit/pr-merge.mjs` is pure: `bestanden` is the file list of the PR (`null` when unreadable), `vloer` the parsed
  `.kit/floor.json` of the tip of main (`null` when missing or not JSON). It gives one reason per kind, each with at most
  five paths as in AC-3:
  (a) a path (`filename` or `previous_filename`) that is `.kit/floor.json`, `scripts/kit/floor.mjs`,
  `scripts/kit/floor-tests.mjs`, `scripts/kit/floor-gate.mjs`, the landing script itself (`scripts/kit/pr-merge.mjs`,
  `scripts/kit/merge-door.mjs`, `scripts/kit/route.mjs`, `scripts/kit/own-skills.mjs`), an attack corpus or the security registry (`test/hooks/rolhek-aanvalscorpus.ts`,
  `test/hooks/rolhek-padcorpus.ts`, `test/security/resources.ts`; no test files, so they cannot stand in the floor list;
  every new route or resource changes the registry, so the owner lands that PR) or a `file` in the floor list on main:
  `touches a floor file (<paden>): the owner lands it`;
  (b) a file with `status` `removed` whose `filename` is a test file (a last path segment with `.test.` or `.spec.`, or a
  `.sql` file under `db/tests/`), or `status` `renamed` whose `previous_filename` is a test file and whose `filename` is
  not: `deletes a test (<paden>): the owner lands it`;
  (c) a path that is `lefthook.yml` or `lefthook-local.yml`, or lies under `.claude/`, `.github/` or `rails/hooks/`:
  `changes settings, hooks or workflows (<paden>): the owner lands it`.
  An unreadable file list (`null`), a floor list that is `null` or has shape errors (`floorShape` of
  `scripts/kit/floor.mjs`) gives only `the files of the PR or the floor list on main cannot be read: the owner lands it`.
  A PR without such a path gives no reason. (b) looks at whole files only: a test case removed or skipped inside a file
  that stays is left to the role gate (R-ROLE-03) and the review, because reading test cases from a patch would be a
  regex over source (R-CODE-01). Test: `test/scripts/pr-merge-vloer.test.ts`
- **agent-samenvoegen/AC-15** — Head check (lesson #1517): `reviewRedenen(head, branch, namen)` gives no reason when
  `namen` (the file names in `.reviewpakket/` in the worktree) holds `<slug>-<head7>.md` or `<slug>-<head7>-fix-<sha7>.md`,
  with `<slug>` the branch name with every character outside `[A-Za-z0-9._-]` replaced by `-` (`packageSlug` in
  `rails/hooks/lib/signal-answers.mjs`, exported as `pakketSlug` from `scripts/kit/reviewpakket.mjs`, which also names
  its files with it; the matcher is `headPackages` there, signal-answers/AC-4) and `<head7>` the first seven characters of `head`; otherwise
  `no review package for the head <head7> on <branch>: review this head first (#1517)`. A package of an older head, of
  another branch, a missing folder or an invalid head (not 40 lowercase hex characters) gives the reason. Test: `test/scripts/pr-merge-vloer.test.ts`
- **agent-samenvoegen/AC-16** — `landRedenen(api, { repo, nummer, head, nu, branch, pakketten })` is what `main()` runs
  (through `landVerdict`, signal-answers/AC-17):
  the reasons of `beoordeelMerge` (AC-3, AC-4, AC-12) plus those of AC-14, the `own skills:` reason of spec land-own-skills and those of AC-15, in that order, and the notes of
  `beoordeelMerge`. For AC-14 it reads the tip of main, the files of the PR (all pages, as AC-3) and `.kit/floor.json` on
  that tip once each; an unreadable tip or a read error gives the unreadable reason of AC-14. `beoordeelMerge` keeps its
  own reads and does not change, so that its tests stay as they are. The reasons of AC-14 and AC-15 are added also when
  `beoordeelMerge` stops early (invalid HEAD, unreadable tip, wrong mode). In AC-14 a list item without `filename` makes
  the list unreadable, as in AC-3. `main()` passes as `branch` the output of `branchVan` (exported from
  `scripts/kit/reviewpakket.mjs`: the short branch name, `detached` when there is none or it cannot be read) and as
  `pakketten` the names in `.reviewpakket/` of the worktree, or `[]` on any read
  error (`pakketNamen`, exported from `scripts/kit/reviewpakket.mjs`). The temporary exception (`TIJDELIJK_TOT`) never lifts a reason of AC-14 or AC-15: they hold also while it is
  active. `landVerdict` adds, after these, the reasons of signal-answers/AC-10 (the Signals answers in the PR
  description), and `mergeVerdict` after those the route reason of minimum-route/AC-2, the verdict reason of reviewer-verdict/AC-13 and the thread rule of github-route/AC-11. Any reason: no write action. Test: `test/scripts/pr-merge-vloer.test.ts`
- **agent-samenvoegen/AC-17** — Preflight (ticket 12, P15, B6): `pnpm pr:preflight` (`scripts/kit/pr-preflight.mjs`)
  says before the PR exists what the owner must land. It reads the committed changes of the branch against
  `refs/remotes/origin/main` (three dots, so from the merge base; `-M`, `-z`, `--no-ext-diff`); uncommitted and
  untracked files do not count. It builds items in the shape of `pulls/<nr>/files` (`filename`, `previous_filename`,
  `status` `added`, `modified`, `removed` or `renamed`, `patch`, `changes`). An owner file is an item with at least one
  of these: (a) a path (old or new path of a rename) for which `mergeDoor` of AC-13 gives `eigenaar`, with the path table
  of the worktree (merged with the app file); (b) `specStatusGeraakt` (AC-12) is true; (c) `hardeRedenen` (AC-14) gives
  a reason for it, with `.kit/floor.json` of `origin/main` (a missing or unreadable floor list: every item).
  After the lines below it prints the factory growth and raised-agent lines of the committed head (budget-per-pr/AC-7).
  The first line on stdout is always the conclusion, exactly one of, with `<n>` the number of items and `<m>` that of
  owner files (the lines without a route argument, or with `lite` or `full`):
  `lands: nothing to land (no committed changes against origin/main)`, whatever the mode or floor list;
  `lands: the owner (mode)` when the mode is not `niet-kritiek`, with no further line;
  `lands: the main session (<n> changed files, none for the owner)`, with no further line;
  `lands: the owner (<m> of <n> changed files)`.
  After the last one follow, each on its own line and in this order: `owner path: <pad>` per path of (a);
  `spec status line: <pad>` per file of (b), with `<pad>` its `filename` (the new path of a rename); and the reasons
  of `hardeRedenen` over all items as they are. It does not name the other files: one change is one PR, and splitting it
  could land half of a change that the owner then refuses (owner, 2026-12-22).
  The optional route argument (spec minimum-route/AC-3): without it `on route ultra the owner lands it` follows after
  the lines of the last two; with `ultra` the third becomes `lands: the owner (route ultra)` and after the fourth and its
  lines comes `route ultra: the owner lands it`. Any other argument list is refused with exit 1.
  It exits 0 with every conclusion, and no hook or CI job runs it. Only with a body file after the route does it refuse:
  exit 1 on growth that the body does not declare (in the template), a brief that `check:brief` refuses, a body file it cannot read or a `gates.json` it cannot judge (spec pr-body-preflight). It does not apply the
  temporary exception (`TIJDELIJK_TOT`), writes nothing and calls no network. Without a readable `origin/main`, merge
  base, path table or `git diff` it prints nothing on stdout and one line with the cause on stderr, and exits 1, so no
  output never means "nothing for the owner". It reads the path table through the same loader in
  `scripts/kit/merge-door.mjs` as `feiten.mjs pad`, so there is no second copy; the output and errors of
  `feiten.mjs pad` do not change. The merge script on `main` stays leading. Test:
  `test/scripts/pr-preflight.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Renaming a protected path to a free path | protected, via `previous_filename` (AC-3) | n/a |
| PR with more than 1000 files | unreadable: the owner merges (AC-3) | n/a |
| Push after the check, before the merge | GitHub refuses: the head SHA no longer matches; running again checks the new head | n/a |
| App without `.claude/gates.app.json` on `main` (404) | only the path table of the template counts | n/a |
| Path table on `main` without `paden` (old form) | unreadable: the owner merges (AC-3) | n/a |
| Private repo without a ruleset, checks green | merge (AC-4): the script checks the checks itself | n/a |
| PR with a protected path and a failed check | both reasons in the output, no write action | n/a |
| App PR with a new spec (`status: voorstel` or `goedgekeurd`) and code | status line touched: the owner merges (AC-12) | n/a |
| App PR that changes only the text of a spec, not the status line | no reason from AC-12; the path check decides | n/a |
| Spec deleted | its status line is in the patch as a removed line: touched (AC-12) | n/a |
| Spec with a very large diff (no `patch`) | touched (AC-12) | n/a |
| `docs/specs/_template.md` or `_mini.md` with a changed status line | counts as a spec: the owner merges (AC-12) | n/a |
| Line `status:` in the body of a spec, outside the front matter | counts as a status line: the owner merges (refuse when in doubt) | n/a |
| Worktree with `onderhoud` that is not the template | `feiten.mjs pad` counts it as the template; that is stricter as long as `db/migrations/**` and the core zones have no decision `agent` (check-docs requires non-`agent` for write ≥ `gate`); `pnpm pr:merge` checks the repository itself (AC-13) | n/a |
| Free file with `status: goedgekeurd` in one PR, `git mv` to `docs/specs/` in the next | touched via (c): the owner merges (AC-12) | n/a |
| Spec moved from `docs/specs/` to another folder | touched via (c) (AC-12) | n/a |
| Spec renamed within `docs/specs/`, no change | not touched (AC-12) | n/a |
| App PR that only sets `status: gebouwd` to `goedgekeurd`, sets a spec back to `voorstel` or only changes `# #<PR>` | touched: the owner merges (AC-12) | n/a |
| Mode `eigenaar` or no `merge` in the worktree | `feiten.mjs pad`: always `merge eigenaar (modus)` (AC-13) | n/a |
| A floor test renamed to another test name | touches a floor file via `previous_filename` (AC-14 a) | n/a |
| A test file renamed to another test file | not a deleted test (AC-14 b); the path check decides | n/a |
| A test deleted while the temporary exception is active | refused all the same (AC-16) | n/a |
| A commit pushed after the review package | the package names an older head: refused until a fixdiff package of the new head exists (AC-15) | n/a |
| A review package made but no review run | refused: no recorded reviewer verdict (reviewer-verdict/AC-12), except the docs-only relief of reviewer-verdict/AC-15; the package itself proves only that the head was packaged | n/a |
| Two heads with the same first seven characters | counted as the same head; the merge itself passes the full SHA (`sha=`), so GitHub still refuses another head | n/a |
| A test case removed or skipped inside a test file that stays | not caught by AC-14 (b); the role gate (R-ROLE-03) and the review remain | n/a |
| A floor test file deleted | two reasons: a floor file (a) and a deleted test (b) | n/a |
| A helper that a floor test imports is changed | not caught: only the listed files count; a broken floor test turns CI red | n/a |
| Running from another worktree than the PR branch | refused by AC-8 (head is not the local HEAD) and AC-15 (no package for that head) | n/a |
| Preflight: a mode-only change of a spec (no patch) | counted as touched, stricter than needed (AC-17) | n/a |
| Preflight: a diff too large for GitHub to give a `patch`, or more than ten pages of files | preflight may name the main session where the merge script refuses (AC-3, AC-12 b); the merge script stays leading (AC-17) | n/a |
| Preflight: branch behind `main`, a newer protected row on `main` | not seen: the table is that of the worktree (AC-17) | n/a |

## Also affects

- AC-14 (ticket 40): `VLOER_EIGEN` in `scripts/kit/floor.mjs` (moved from the merge script, spec minimum-route/AC-4); the listed titles are in spec floor-list AC-5.
- AC-17 (ticket 12): `scripts/kit/pr-preflight.mjs` (new), `scripts/kit/merge-door.mjs` (the loader),
  `scripts/kit/feiten.mjs`, `package.json`, `docs/operations/recepten.md`, `docs/plans/backlog/framework-refactor.md`,
  the ticket, a changelog fragment and `.claude/skills/opleveren/SKILL.md` (withdrawn) (step 1, owner approval 2026-12-22).

- `docs/template/adr/0093-agent-onder-eigenaaraccount.md` (new); `Herzien:` lines in ADR 0089, 0069, 0045, 0039 and 0091.
- Follow-up, not in this PR (the role gate stays out of it): comments that still name the review of a code owner as the boundary
  in `rails/hooks/rolhek.mjs`, `rails/hooks/lib/document-state.mjs`, `.github/workflows/leerpunt-bewijs.yml` (withdrawn) and
  `test/scripts/github-ruleset.test.ts`.
- `docs/framework.md`: R-REPO-01, R-REPO-02, R-CI-07, R-ROLE-10, R-WORK-05, R-DOC-09 and step 7 of §8; `AGENTS.md` (the rule
  about who merges); `.claude/skills/opleveren/SKILL.md` (withdrawn) (main session with Edit, owner approval);
  `docs/operations/agent-doorloop.md`. R-WORK-12 does not change.
- `docs/nieuwe-app.md`: 4.1 (the caution about the App), 6.2 (ruleset without review by a code owner, no App, no token),
  phase 10 (what does not exist yet, and the line "Later aanzetten" about `--bypass-beheerder`), "A protected path of your own" (in an app
  `besluit-pr` or `voorReview` protects).
- `docs/template/specs/templateregime.md` (templateregime/AC-1, -2, -6, -7, -14 and the edge cases with them),
  `docs/template/specs/app-padtabel.md` and `docs/template/specs/leerlus-bewijs.md` (each one sentence about the code owner or the App),
  `docs/roadmap.md` (the item about the GitHub protection), `docs/template-changelog.md`.
- `scripts/github-ruleset.sh`, `test/scripts/github-ruleset.test.ts`, `test/scripts/github-ruleset-templateregime.test.ts`.
- Existing tests that change because this spec changes the behaviour (R-TEST-02): in
  `test/scripts/schrap-documentbewaking-templateregime.test.ts` the case that requires the merge script not to read `/files`
  (dropped: the path check reads them again); in `test/scripts/pr-merge.test.ts`, `test/scripts/pr-merge-padtabel.test.ts` and
  `test/scripts/pr-merge-omvang-steekproef.test.ts` the fake API gets the `files` endpoint and the endpoints of the
  boundary check disappear; the expectations about mode, PR, checks, `main` and closing lines stay. Exception: in
  `test/scripts/pr-merge-padtabel.test.ts` the case with the old form of the path table (without `paden`) from now on expects the
  reason "niet te lezen" instead of a merge, because the script reads the table again and refuses when in doubt.
- `docs/template/specs/padtabel.md`: How it works 7 and AC-5 (then: "het mergescript leest alleen nog de modus") get a reference
  to this spec.
- `.claude/gates.json`: only the `$comment` (what `merge` and `CODEOWNERS` mean). The path table itself does not change.
- Not: `rails/hooks/lib/rolhek.mjs`. The rules stay; the role gate already lets through `pnpm pr:merge <nr>` from the main session.
- AC-14 to AC-16 (ticket 09 of the framework refactor, guard part; owner decisions 2026-12-19): `scripts/kit/pr-merge.mjs`
  (imports `scripts/kit/floor.mjs` and `scripts/kit/reviewpakket.mjs`), `scripts/kit/reviewpakket.mjs` (exports
  `branchVan`, `pakketSlug` and `pakketNamen`; its output does not change), `.claude/skills/opleveren/SKILL.md` (withdrawn) (step 4,
  owner approval 2026-12-19), `docs/operations/agent-doorloop.md` ("Temporary exception": these refusals are never
  lifted), `AGENTS.md` and `docs/framework.md` R-REPO-01 (the temporary exception no longer covers "any PR"), the AC-12
  parenthetical above, ticket `docs/plans/backlog/framework-refactor-tickets/09-merge-without-prompt.md`. Existing tests of
  `beoordeelMerge` do not change: the new refusals are in `hardeRedenen` and `reviewRedenen`, combined in `landRedenen`.
  Not in this PR: removing the `ask` rule on `pnpm pr:merge` in `.claude/settings.json`; that is a lever and waits for
  the starting measurements (ticket 07).
- AC-12 and AC-13 (WP2 of the review of 2026-12-01): `scripts/kit/merge-door.mjs` (new), `scripts/kit/pr-merge.mjs`,
  `scripts/kit/feiten.mjs`. Existing tests that change because AC-13 lengthens the output of `feiten.mjs pad` (R-TEST-02):
  the expectations with `toBe` in `test/scripts/app-padtabel-feiten.test.ts` get `, merge …` at the end; nothing else.
  The expectations assume the fixture `nieuw()` from `test/rails/padtabel-kit` (with `onderhoud` and mode
  `niet-kritiek` or without, as the fixture is): the tester records the actual outcome per case in the new tests,
  the main session takes that over in the old ones.
  Docs: the terms gate path and owner path in `docs/framework.md` (§8 with step 7 and R-WORK-04, -08, -12, R-ROLE-01, -08,
  R-DOC-09, §10 with R-REPO-01, -03, R-CI-07, §13), `AGENTS.md`, `.claude/rules/core.md` (mirror of R-REPO-03), the
  skills, `docs/gouden-pad.md`, `docs/operations/agent-doorloop.md` and `docs/operations/recepten.md`; R-REPO-01, step 7,
  R-WORK-08, R-WORK-12, R-DOC-09 and AGENTS.md name the condition "without a changed status line of a spec" with it. R-WORK-08 gets the sentence that going back
  to `voorstel` in an app also goes via the owner. Follow-up, not in this PR, because both are `besluit-pr` and require their own
  decision PR: the words "beschermd pad" in the messages of the role gate (`rails/hooks/**`) and the `merge` sentence in the
  `$comment` of `.claude/gates.json` (which does not yet name the spec status). ADR 0093 does not change: decision B1 is in OV-5
  and in this spec.
- After the merge, by the main session with approval in the question prompt: `scripts/github-ruleset.sh BramLambertJansen/template`
  (removes the bypass of the trial and the review by a code owner from the ruleset).

## Out of scope

- Deriving `gebouwd` from the merge (takeover plan point 4a): its own PR afterwards.
- GitHub auto-merge and a notification afterwards (ADR 0093, Alternatives).
- A machine account or bringing back the review by a code owner for an app with real users: its own app ADR.
- Deleting `CODEOWNERS` and `scripts/kit/codeowners.mjs`; changing the role gate; a lighter review route for docs.
- Removing the App `bram-template-agent` from the repo: the owner does that on GitHub.

## Test plan

Tests first (R-PRIN-04), by the tester (risk work). AC-1 and AC-2 as unit tests on a pure function
`beschermdPad(pad, tabel, repo)` with the real `.claude/gates.json`, a variant without `onderhoud`, and a `gates.app.json` with
a row `besluit-pr`, a row `voorReview` and a row `eigenaar`. AC-3 and AC-4 in `test/scripts/pr-merge-samenvoegen.test.ts`
with a fake API per endpoint: per reason no write action, and on success an empty list of reasons. AC-5 in the existing
ruleset tests on the payload and the options. AC-6 as a test that the files are gone and the statuses are right. AC-7 is evidence after the
merge, not a test.

AC-12 and AC-13, tests first by the tester (a `besluit-pr` path with code is risk work) in new test files: AC-12 as
unit tests on `specStatusGeraakt` and via `beoordeelMerge` with a fake API (one `files` call, both reasons side by side,
the reason of AC-3 for an unreadable list); AC-13 by running `feiten.mjs pad` in a fixture folder with and without
`onderhoud`.

AC-17, tests first by the tester: run `node scripts/kit/pr-preflight.mjs` in a fixture repository with an
`origin/main` ref, with an owner path, only free paths, a deleted test, a test renamed to a non-test, a spec with only
a text change and one with a status change.

## Open questions

- **OV-1 ✅ decided** — Identity: the owner's account, no App or machine account (owner, 2026-11-18).
- **OV-2 ✅ decided** — Ruleset without review by a code owner and without bypass; the merge script decides on the path table
  (owner, 2026-11-18, after the trial with #794 and #795).
- **OV-3 ✅ decided** — App: narrow list (auth, migrations, safeguards, core); template: broad as now; private repo without a
  ruleset: soft mode (owner, 2026-11-18). "Safeguards" is worked out as write level `voorReview` or higher; tests are
  free in an app.
- **OV-4 ✅ decided** — No auto-merge: the script merges on green at the checked head SHA (owner, 2026-11-18, after
  the spec review).
- **OV-5 ✅ decided** — The spec status stays an owner decision in an app, with a check in `pr:merge` (owner,
  2026-12-01, solidifying decision B1 of the review; AC-12).
