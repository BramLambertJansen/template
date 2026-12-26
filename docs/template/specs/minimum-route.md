---
status: approved
namespace: minimum-route
---

# The minimum route from a script

## Goal

A script reads the lowest allowed route from paths, and the landing script refuses every PR on ultra
([ADR 0126](../adr/0126-three-work-routes.md), ticket 66, D16, D42, D48).

Three build PRs, all ultra, in order: **PR 1** landing (AC-1 to AC-5), **PR 2** script (AC-6 to AC-13), **PR 3** the way down for pins
(AC-14 to AC-17).

## Roles and who sees what

| Role | Does | May not |
|---|---|---|
| main session | asks the minimum at intake, writes the route line | choose below the minimum, except the way down |
| reviewer | compares the chosen route with the minimum of the real diff, checks the way down | go lower in doubt |
| owner | lands every PR on ultra | — |

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no API route.

## Integration

n/a — no new external call.

## Copy the shape of

- `scripts/kit/budget.mjs`: `declaresGrowth()`, one line outside HTML comments.
- `scripts/kit/feiten.mjs`: `padRegel()`, which runs without the toolchain.

## Reuse and UX

Reused: `padNiveau`, `leesPadtabel`; no second list of paths. No screen.

### Modules

- `scripts/kit/floor.mjs` (PR 1) gets `VLOER_EIGEN`, `KERN_BESTANDEN` (the lefthook files) and `vloerBestanden(lijst)` from `pr-merge.mjs`,
  exported, still without imports. `VLOER_EIGEN` gains `scripts/kit/route.mjs`: it decides who lands.
- `scripts/kit/route.mjs`: PR 1 makes it with the parsers, PR 2 adds the pure `minimumRoute(changes, { table, floor })`, `changes`
  being `{ path, inBase }[]`. Path table and floor list come from the worktree. It never imports `pr-merge.mjs`: that loads TypeScript and `reviewpakket.mjs` (a cycle).
- `leesPadtabel(root = '.')` in `merge-door.mjs` (PR 2): the review package also runs from a subfolder.

### Rules per path (binding, PR 2)

The highest level that holds counts, per path and for the whole; its reasons are joined with `, `.

| Level | When | Reason in the output |
|---|---|---|
| ultra | in `vloerBestanden` | `floor file` |
| ultra | in `KERN_BESTANDEN` | `git hooks` |
| ultra | write `altijdVragen` | `write altijdVragen (<globs>)` |
| ultra | matches `VLOER` of `padtabel.mjs` and write is lower, so the branch loosened its row | `floor of the path table (<globs>)` |
| ultra | decision `besluit-pr` | `decision besluit-pr (<globs>)` |
| ultra | matches `migraties` and is in the base | `existing migration (<glob>)` |
| ultra | matches a glob of `schrijfrecht.architect` with the segment `adr`, and the list also holds a file that is no `.md` | `ADR with code (<glob>)` |
| full | write `voorReview` | `write voorReview (<globs>)` |
| full | matches a glob of `schrijfrecht.architect` | `spec or ADR (<glob>)` |
| full | matches `migraties`, not in the base | `new migration (<glob>)` |
| full | source `standaard` in both columns | `unknown path (no row in the path table)` |
| lite | everything else, also write `gate` and decision `eigenaar` (D48) | none |

A path under `starter/` counts as itself and as the path without that prefix, the place it gets in an app; the strictest wins and the output
names the path as given. So `starter/AGENTS.md` weighs as much as `AGENTS.md`, for the levels and for the judge lines.

**Judge lines**, what only a reader can decide: one line per text, `judge: <text>: <paths, joined with ", ">`.

| Path | Text | Only when the whole is |
|---|---|---|
| `.md` with write `voorReview` | `ultra when it changes a rule about roles, review or rights` | full |
| other file with write `voorReview` | `ultra when it weakens a check` | full |
| other file, no `testpaden` match, decision `eigenaar` and write below `voorReview` | `ultra when it changes auth, a right or data isolation, not lite when it changes a contract` | lite or full |
| `.md` with decision `eigenaar` from a row of its own (source not `standaard`) and write below `voorReview` | `not lite when it changes a decision or instruction` | lite |

### Output (verbatim)

`node scripts/kit/feiten.mjs route <path> [<path>…]`, exit 0:

```text
minimum route: full
full: CLAUDE.md: write voorReview (CLAUDE.md)
judge: ultra when it changes a rule about roles, review or rights: CLAUDE.md
not in a path: check the risk list of R-WORK-04 (auth, rights, RLS, money, concurrency, existing rows, dependency, trust boundary, security, hard recovery); in doubt the higher route
way down: only a small text change that alters no rule, decision, right or instruction, or a PR that only moves pins, no major (R-WORK-03); say so in the route line, the reviewer checks it
```

Paths in input order, each once; every path above lite has a line with its own level, also when the whole is higher. `not in a path` is always there, `way down` only above lite.

### Route line and review package (binding)

- **PR line:** `Route: <lite|full|ultra>: <reason>`, optionally after `- ` or `* `; names in lower case. HTML comments
  and code fences (three or more backticks or `~`), also unclosed, do not count; comments go first, then fences. `routeLine(body)` reads it with `parseRoute(value)`, also the parser of `--route`.
  A reason without a letter or digit, `<reason>`, or a control or invisible
  character is malformed. A visible line that only looks like one (another case, indented, quoted, bold or another list mark) counts as malformed.
- **Package:** `reviewpakket.mjs --route "<route>: <reason>"` gives `## Route` between `## Spec` and `## Signals`: first
  `Chosen: <route>: <reason>` or `Chosen: none (no --route given): blocking`, then the lines of the script over the whole branch, always from the merge base with `refs/remotes/origin/main`, then, when
  chosen is lower, `The chosen route is below the minimum: blocking, unless the reviewer agrees with the way down`.
- **Up, never down:** the script stops when an earlier package of this branch (every file in `.reviewpakket/`
  named `<slug>-<sha7>.md` or `<slug>-<sha7>-fix-<sha7>.md`, as `headPackages` reads them, and whose heading names this branch) has a
  `Chosen:` route and `--route` is lower or missing. After the merge the cleanup of `opleveren` removes the packages of the branch.

### Pins only, the second way down (binding, PR 3)

A PR may be lite whatever the minimum when its whole diff only moves pins:

- **A pin** is the exact version of a dependency, tool, image or GitHub Action that is already there, also as a workflow input (`version:` under an
  Action), with its digest or SHA and the version comment beside it. It moves to a newer version. The lockfile may only follow: what pnpm resolved for
  that version, also a new transitive package, without a change in `pnpm-workspace.yaml`. A version locked within an unchanged range counts as a pin.
- **Not:** a major (as Renovate names it), an older version, another digest or SHA under an unchanged version, another name, registry or source, a
  range, or any other changed line: code, configuration, test, text.
- **Age:** at least 7 days, security update or not (OV-4), of what runs: the release of the package or tool, the build of the image behind the
  digest, the release of the Action behind the SHA. The age of the same version elsewhere is no proof.
- **Evidence in the PR:** the main session compares version, digest or SHA with its source and shows the date, with command and output, for every PR with
  the label `security`, for whatever Renovate gives no date, and for the whole diff, lockfile sources included, when a commit on the branch is not
  from Renovate. It names every new package in the lockfile. The note of AC-17 is no evidence.
- **Who:** the main session says `pins only` in the route line; the reviewer checks the evidence on the real diff, in doubt or without it the minimum
  holds. The owner lands it, also during the temporary exception of R-REPO-01 (until 2027-01-01 `pr:merge` does not refuse a PR with only `compose.yaml`,
  `mise.toml` or a `Dockerfile`: there the main session leaves it to the owner).

This loosens a rule: no spec, tester, extra readers or `security-review` on such a PR. What still holds back a malicious or broken version: for npm the
age and `trustPolicy` of pnpm at install and osv-scanner; for Actions, images and tools only the age in Renovate or in the evidence and the digest or
SHA (a tool in `mise.toml` has no checksum); for all of them the CI, which does not run every workflow, the reviewer and the owner. None of these reads
the code of the new version; the route of today did not ask for that either.

## Acceptance criteria

PR 1:

- **minimum-route/AC-1** — `routeLine(body)` gives the route and reason for exactly one valid line, also with CRLF or a list mark. No line,
  a line only in a comment or fence, a lookalike, an unknown name, `Route: Ultra: x`, an empty reason, the unfilled
  template line and two lines (also equal, or one malformed) each give no route. Test: `test/scripts/route-line.test.ts`
- **minimum-route/AC-2** — `mergeVerdict` of `pr-merge.mjs` adds one reason after those of `landVerdict` and before the thread rule, which
  stays the last read: `the route of the PR is ultra: the owner lands it`;
  `the PR description has no Route: line: add "Route: <lite|full|ultra>: <reason>" outside a comment`;
  `the PR description has a malformed Route: line: use "Route: <lite|full|ultra>: <reason>"`;
  `the PR description has more than one Route: line: keep one`; or, on a failed read or a `body` that is missing or neither a string nor null,
  `the route of the PR cannot be read: the owner lands it`. `lite` and `full` add nothing. The temporary exception lifts none of these. Test: `test/scripts/pr-merge-route.test.ts`
- **minimum-route/AC-3** — `pnpm pr:preflight [lite|full|ultra [<body-file>]]`: with `ultra` and no owner file the first line is
  `lands: the owner (route ultra)`; with owner files the lines of today, then `route ultra: the owner lands it`. Without an argument the
  lines of today, then `on route ultra the owner lands it`. With `lite` or `full`, with nothing to land, or in mode `eigenaar`:
  exactly today's lines. The factory growth comes after these; a body file adds what spec
  [pr-body-preflight](pr-body-preflight.md) says. Any other argument list, also a body file without a route, a route name as second argument or a third argument: nothing on stdout,
  `pr-preflight: usage: pnpm pr:preflight [lite|full|ultra [<body-file>]]` on stderr, exit 1. Test: `test/scripts/pr-preflight-route.test.ts`
- **minimum-route/AC-4** — `floor.mjs` exports `VLOER_EIGEN`, `KERN_BESTANDEN` and `vloerBestanden`, has no import, and `pr-merge.mjs` uses them without a copy
  of its own. `hardeRedenen` refuses `scripts/kit/route.mjs` as a floor file. Test: `test/scripts/floor-files.test.ts`
- **minimum-route/AC-5** — The PR template has the line `Route: <lite|full|ultra>: <reason>` outside a comment under `## What and why`, so an unfilled one is
  refused (AC-1). R-REPO-01, ADR 0126 point 5 and the skill `opleveren` say that `pr:merge` refuses ultra and a missing line, and no longer
  that it does not see the route. Test: `test/rails/minimum-route-docs.test.ts`

PR 2:

- **minimum-route/AC-6** — `minimumRoute` gives per row of "Rules per path" the level and reason, and the highest level over several paths.
  `src/core/shared/x.ts` (example) (write `gate`) and
  `src/shared/permissions.ts` (decision `eigenaar`) stay lite. `starter/AGENTS.md` is full and `starter/.claude/settings.json` is ultra. A changed
  template ADR is full alone or with other `.md` files, and ultra next to `src/web/x.tsx` (example). Test: `test/scripts/route.test.ts`
- **minimum-route/AC-7** — The judge lines appear per row of their table, only at the levels of its last column; `src/shared/permissions.ts` and
  `src/core/shared/can.ts` get theirs alone and next to a spec, a test file gets none. Test: `test/scripts/route.test.ts`
- **minimum-route/AC-8** — The CLI prints the output above, verbatim, for its example, and works without pnpm on the PATH. A migration path is `inBase` when it exists
  in the merge base with `refs/remotes/origin/main`; when git cannot tell, it counts as existing. `feiten.mjs routes` and `pad` do not change, and
  a path named like a section (`routes`) is read as a path. Test: `test/scripts/feiten-route.test.ts`
- **minimum-route/AC-9** — Never lite on failure: no path; an unreadable or old-form path table or app file; a missing or invalid floor list; a path that is empty,
  absolute, starts with `-`, holds a backslash, a control character, on the command line a glob character (`*?[]{}`; in a real diff
  these are plain names), or an empty, `.` or `..` segment (so also a trailing slash), or is an existing
  directory. Each prints only `minimum route: ultra` on stdout and one line `feiten route: <cause>` on stderr (outside Claude Code, whose safeguards line may come before it), exit 1,
  also next to valid paths.
  Test: `test/scripts/feiten-route.test.ts`
- **minimum-route/AC-10** — Corpus: the changed files of ten landed PRs, a fixture with status, give this level, also for paths that are gone today. Test: `test/scripts/route-corpus.test.ts`

  | PR | Kind | Minimum | Judge line |
  |---|---|---|---|
  | 1550 | one e2e test | lite | no |
  | 1640 | ticket statuses in docs/plans | lite | no |
  | 1670 | docs/operations and plan files | lite | yes |
  | 1592 | storage, changed spec | full | yes |
  | 1654 | web, changed specs | full | yes |
  | 1646 | a skill, CLAUDE.md, docs/operations | full | yes |
  | 1634 | ADRs and a spec | full | no |
  | 1565 | dependency major | ultra | no |
  | 1662 | new migration, src/core/api/db | ultra | no |
  | 1663 | role gate | ultra | no |

- **minimum-route/AC-11** — The package has `## Route` as above, the same with `--basis` or `--sinds` as without, from
  `git diff --name-status --no-renames -z`: a rename counts as its old path (in the base) and its new one. A failure of AC-9 gives
  `minimum route: ultra (<cause>)` and still a package. `--route` with an invalid value stops with
  `reviewpakket: invalid route <value>; use "<lite|full|ultra>: <reason>"`, exit 1, no package. A lower or missing `--route` after an earlier package of the
  branch, on an older, an amended or the same head, stops with `reviewpakket: <file> has route <route>: the route goes up, never down`, exit 1, and leaves that
  file as it was. A package of another branch does not count. Test: `test/scripts/reviewpakket-route.test.ts`
- **minimum-route/AC-12** — `reviewer.md`, `docs/operations/review-checklists.md` and R-WORK-02 say: no `--route`, a route too low for the work or one below the minimum is blocking, the last except the way down
  when the reviewer agrees, in doubt not; the route goes up, never down. The skill `opleveren` and R-WORK-11 name
  `--route`; its "Merging" part and R-REPO-01 say that `pr:merge` refuses an ultra minimum, its "Cleanup" removes the packages of the branch. Test: `test/rails/minimum-route-docs.test.ts`
- **minimum-route/AC-13** — `mergeVerdict` also refuses when the route line is lower than the `Chosen:` route in the package of the head:
  `the route line (<route>) is lower than the reviewed route (<route>): the route goes up, never down`. A package without a chosen route gives
  `the review package of the head names no route: package it again with --route`. A package whose `## Route` has `minimum route: ultra`, with or
  without a cause, gives
  `the minimum route is ultra: the owner lands it`, also when the way down was used. No package, or an unreadable one, adds nothing: the head check
  or the Signals reason refuses then. An ultra minimum gives only its own reason of these three (those of AC-2 stay), and without a valid route line only the comparison is left out.
  Test: `test/scripts/pr-merge-route.test.ts`

PR 3:

- **minimum-route/AC-14** — For `.github/workflows/ci.yml` the CLI prints `minimum route: ultra` and the `way down` line above, verbatim: the script names
  both cases and applies neither. Test: `test/scripts/feiten-route.test.ts`
- **minimum-route/AC-15** — R-WORK-03 names both cases, and for pins: a newer version, same name and source, no range, no major, no new digest or SHA under an unchanged version, what runs at least 7 days old, no code,
  configuration or test change, the owner lands it. R-WORK-04 excepts a pins-only PR from its whole ultra list, not from one word. Test: `test/rails/minimum-route-docs.test.ts`
- **minimum-route/AC-16** — `compose.yaml` has exactly one image `mcr.microsoft.com/playwright`, pinned by digest, and its tag is `v<version>-<distribution>` with the
  exact version of `@playwright/test` in `package.json`. Test: `test/scripts/renovate-config.test.ts`
- **minimum-route/AC-17** — One rule in `renovate.json` matches the managers `github-actions` and `npm`, only for `minor`, `patch`, `pin` and `digest`, and its one
  `prBodyNotes` entry is this line, which `declaresGrowth` accepts:
  `Factory-growth: only longer version numbers and digests; a commit by hand that adds more changes this line`.
  Test: `test/scripts/renovate-config.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Open PR without a route line when PR 1 lands | refused until the line is added | n/a |
| Intake names a directory that does not exist yet | read as a file, so it can come out too low; name files (R-WORK-02), and the real diff corrects it | n/a |
| An uncommitted change to the path table or floor list | counts; under `## Route`, after the lines of the script, the package says `The path table or the floor list has uncommitted changes: the minimum is not that of the head` | n/a |
| Open branch with a package from before PR 2 | refused until it is packaged again with `--route` | n/a |
| Two branches with one slug (`feat/x`, `feat-x`) on one head | the second stops: `reviewpakket: <file> is of another branch: move it first`, exit 1 | n/a |
| `--spec` that is a heading (`#`) or holds a control or invisible character | stops as an invalid value, exit 1, no package | n/a |
| Packages made on a detached HEAD | all named `detached`, so an earlier one can stop an unrelated one: delete it by hand | n/a |
| Typo in `README.md` (no row) | full; the way down applies | n/a |
| The branch lowers a row in `.claude/gates.json` | that file itself is ultra, also when its own row is gone (`VLOER`) | n/a |
| An update needs a code, settings or test change, also as a commit by hand on the Renovate branch | no longer pins only: the minimum holds | n/a |
| The Playwright or dbmate image stays behind, because its registry gives no release date | the PR is red until someone sets tag and digest by hand; still pins only, when the build date of that image is in the PR and at least 7 days ago; else the minimum holds | n/a |
| A commit by hand grows the factory on a branch with the note of AC-17 | `check:budget` stays green, because the line counts for the whole PR; it still prints the files that grew, and the reviewer blocks a reason that is no longer true | n/a |
| A major that grows a counted file | no note: whoever finishes it writes the line | n/a |

## Also affects

- PR 1: specs agent-samenvoegen AC-14, AC-16 and AC-17, floor-gate AC-5, floor-list, github-route AC-11; `docs/framework.md` R-REPO-01, ADR 0126 point 5 and
  Consequences (`Revised:` line), `docs/operations/recepten.md`.
- PR 1, existing tests (R-TEST-02): the body in `test/scripts/pr-merge-gesprekken.test.ts` gets a route line; `meldt` in
  `test/scripts/pr-preflight.test.ts` gets the line of AC-3 only where the PR has something to land and the mode is `niet-kritiek`, and so does the exact
  `LANDING` output there (line 491).
- PR 2, existing test: the package in `test/scripts/pr-merge-gesprekken.test.ts` gets a `## Route`.
- PR 2: agents-leveren AC-15 and the heading lists in `test/scripts/reviewpakket.test.ts` and `test/scripts/signals.test.ts` (signals/AC-1); `docs/how-it-works.md`; R-WORK-02 and R-WORK-11.
  `reviewer.md` (3886 of 3900 bytes) and `review-checklists.md` (4595 of 4600) are full (`test/rails/review-checklists.test.ts:35`, `:64`): cut text there.
- Both: a changelog fragment, a `Factory-growth:` line, `.kit/parser-keywords.json`. The main session edits `.claude/` with the
  owner's approval. Checks: `check-docs`, `check:budget`, `pnpm ratchet`.
- PR 3, texts: `WAY_DOWN` in `scripts/kit/route.mjs`; R-WORK-03 and R-WORK-04; `docs/how-it-works.md` (step 2, the row "When" and the paragraph on protected files);
  `docs/glossary.md` (critical work); ADR 0126 point 3. The skill `intake` is shared with the starter, so its line adds only `or a case in "Routes"`, of the repo file; `.claude/repo.md` already points to R-WORK-03. Spec intake: the row `## Plan card`; its AC-5 stays true.
- PR 3, no change: R-WORK-02, `reviewer.md`, `review-checklists.md` and the skill `deliver` say only "the way down".
- PR 3, Playwright: the rule in `renovate.json` and the comment in `scripts/check-image.sh` no longer say that Renovate keeps the two equal, but that a test in the template does and
  that the image is set by hand.
- PR 3, existing tests (R-TEST-02): the constant `WAY_DOWN` in `test/scripts/feiten-route.test.ts` and `test/scripts/reviewpakket-route.test.ts`, because the sentence changes.
- PR 3, budget: of the files with pins only `.github/workflows/` and `package.json` count; `compose.yaml`, `Dockerfile` and `mise.toml` are in `.kit/starter.json`,
  so the groups dbmate and node need no note. Spec budget-per-pr: Renovate may write the line too. `renovate.json` goes to the starter: the line also appears in an app, where the check only reports.
- The role gate (`rails/hooks/lib/rolhek.mjs`) allows the new argument forms: no settings or `allowed-tools` change.

## Out of scope

- A deleted test: `pr:merge` already refuses it and `## Signals` names it. `pr:merge` recomputing the minimum; the script applying the way down; the starter (ticket 56); intake (ticket 68).
- PR 3: `check:budget` itself, and the starter rules (`starter/AGENTS.md`, `starter/.claude/repo.md`): an app has no script that gives the minimum and its own route
  list, so it keeps the stricter rule until the template has used this one.

## Test plan

- PR 3: AC-16 is already true, so its proof is a change on one side that turns it red. By hand, after landing: the first grouped Renovate PR shows the line of
  AC-17 and `check:budget` is green.
- Tests first by the tester, per PR. AC-3, AC-8, AC-9, AC-11 on a real temporary repository; AC-2 on a fake API.
- PR 1 carries its own route line, PR 2 its own `## Route`.

## Open questions

- **OV-1** — An ADR gives ultra in an app (`docs/adr/**`, `besluit-pr`) and full in the template, while R-WORK-04 asks ultra for such a path only "with code".
  With code both are ultra.
  Recommendation: keep; it errs upward and touches only apps.
- **OV-2 ✅ decided** — `pr:merge` compares the route line with the reviewed route (AC-13); else a PR reviewed as ultra can land as lite.
- **OV-3 ✅ decided** — files under `starter/` weigh as the place they get in an app; no new row in `.claude/gates.json`, so no write right changes.
- **OV-4** — A security update skips the 7 days of Renovate. May it still be lite as pins only?
  Recommendation, and what this spec says: not before the version is 7 days old; until then the minimum holds, because the waiting time is the main
  guard against a malicious release. The owner decides by landing.
