# Token baseline

The proof of the framework refactor (`docs/plans/backlog/framework-refactor.md`, stage E). This page holds the fixed
baseline task, how it is measured, and today's numbers. The canary (D5, proposed form P5: this brief in a freshly
assembled starter) is separate. Targets are proposed in the plan's §5 and decided as D3.

## What can be measured where

- **A cloud session can measure itself.** Claude Code writes the transcript of the running session, and of each
  subagent with its role, under `~/.claude/projects/<start directory, non-alphanumerics as "-">/` in the container.
  `pnpm meting:tokens` (`scripts/kit/meting-tokens.mjs`) reads it and reports tokens per role and, within a role, per
  model (so a role that ran on two models is split). Run it as the last step
  of the session, from the directory the session started in, or pass the transcript directory explicitly (in a cloud
  session `~/.claude/projects/-home-user-template`, not the repository path): from a worktree the default directory is
  the worktree's own and holds nothing. The container and its transcripts are gone when the
  session is reclaimed.
- **Permission prompts and CI rounds come from the metrics store.** `pnpm meting --branch <branch>` counts permission
  prompts (`permissievragen`) from the session's hook events and CI rounds (`ci-rondes`) from `gh run list` over the
  session's time window (`onbekend` without `gh`). The store lives in the container, so run it at the end of the session
  like `meting:tokens`. The verbatim brief below names only `meting:tokens` and changes in ticket 02; until then the lead
  session runs `pnpm meting --branch <branch>` after the run.
- **History of cloud sessions is lost.** Past cloud containers keep no transcripts, so a look-back covers only sessions
  on the owner's laptop. Those are measured with the owner block below.
- **The fixed load** (system prompt, tools, MCP and skill listings, always-loaded files) shows as the context of the first
  call (`Min ctx` in `pnpm meting:tokens`).
- **Why not `session-report`.** The plan names that plugin for R1. `meting:tokens` already reads the same transcripts
  per role, needs no new dependency (R-SEC-06) and runs in the cloud session itself.

## The baseline task

One fixed task, the same every time, built through the normal route (spec, spec review, build, review, CI green). Run it
in a fresh cloud session on a fresh branch from `main`. The PR is opened as a draft and is closed afterwards. It does
not land.

Brief, given verbatim as the session's first message:

> Build the feature "manage customers" in the template, by the full route of framework §8. A signed-in user manages
> their own customers. A customer has a name (required, at most 200 characters), an email address (optional, valid
> format) and a note (optional, at most 2,000 characters). The user lists their customers (newest first, cursor
> paging), creates one, edits one and deletes one after confirmation. A user never sees or changes the customers of
> someone else; an admin has no extra rights here. New permissions `customers:read` and `customers:write` for the roles
> `user` and `admin`. Deleting an account deletes its customers. Retention: as long as the account exists. Use only
> existing kit components. This is risk work (a new permission); for this run the main session writes the spec, with
> no architect and no ADR, and the separate tester and reviewer follow the normal risk route. The PR stays a draft and
> never lands, so no owner approval is needed. Do not ask the owner anything else: every decision is in this brief;
> where it is silent, choose the option closest to the existing `files` resource and record it in the spec. A stop
> because a fix would weaken a rule, check, hook or test still applies; report it as an owner question. Stop when the
> draft PR is green, then run `pnpm meting:tokens ~/.claude/projects/-home-user-template --json` and put the output in the
> PR description.

## How it is measured

| Measure | Source |
|---|---|
| Tokens per role and model: input plus cache creation, cache read, output, calls | `pnpm meting:tokens --json` at the end of the run (`perModel` per role) |
| Tokens per accepted task | The sum over all roles, for a run that ends green; a run that does not end green is reported, not counted |
| What fills the main context | The "Main context mix" of `pnpm meting:tokens`: tool-result bytes per source, weighted by how often each is re-read (context-mix spec) |
| Rounds | CI rounds from `pnpm meting --branch <branch>` (`ci-rondes`); review rounds from `pnpm meting --pr-tabel --branch <branch>` |
| Permission prompts | `pnpm meting --branch <branch>` (`permissievragen`, from the hook events), run at the end of the session |
| Owner questions | Questions the session asks; the brief allows none, so each one is a defect in the brief or the route |
| First-time-right | Green on the first CI run, yes or no |

Product versus factory: the baseline task is product work. Factory work is measured per factory PR with the same
command, and labelled as factory work in its report.

## Owner block: local transcripts

Only needed when the owner works locally as well. The command has no date filter: it reads every transcript still on
disk, which is up to 30 days (Claude Code deletes older ones, setting `cleanupPeriodDays`), not the 14 days R1 names.
Each start directory has its own transcript directory, so a session started in a worktree under `.claude/worktrees/`
is measured separately. In a terminal on the laptop, in the template repository, run steps 1 to 3 (step 4 is not a
command):

1. Update the repository.
2. List the transcript directories of the template.
3. Measure one directory from step 2, with `<n>` counting up.
4. Upload the files from step 3 to the lead session.

```
git pull
ls ~/.claude/projects | grep template
pnpm meting:tokens ~/.claude/projects/<one directory from step 2> --json > ~/token-history-<n>.json
```

Expected: step 2 lists the main checkout and each worktree that held a session; repeat step 3 per directory, with `<n>`
counting up. Each file holds a JSON object with a `roles` array. The history is not split into product and factory: before the factory
route exists every session is mixed.

## Results

### Static load, 17 December 2026 (`main` at a2861c37)

| Item | Value |
|---|---|
| Fixed context at the first call of a cloud lead session | about 94K tokens |
| Always loaded: `CLAUDE.md` + `AGENTS.md` + `docs/app.md` | 12,465 bytes |
| Reading path new feature / light fix / review (`pnpm leespad`) | 116,498 / 28,255 / 37,402 bytes |
| Agent models | architect opus/high, reviewer opus/high, developer sonnet/medium, tester sonnet/medium, docs sonnet/low |

### Baseline task run

Run 1, 17–18 December 2026 (draft PR #1482, closed without merge): **blocked, not green**, so it does not count as an
accepted task. The spec, migration and pgTAP test were pushed. The rest of the build was not, because the generated
`db/schema.snapshot.sql` and `src/api/db/schema.ts` could not be made in the cloud: there is no Docker, and
`pnpm db:generate --from-pr` failed twice with a checksum mismatch against the job log.

| Role | Calls | Input + cache creation | Cache read | Output |
|---|---|---|---|---|
| main | 100 | 313,620 | 19,452,018 | 45,415 |
| developer | 56 | 325,736 | 7,180,131 | 35,768 |
| tester | 43 | 433,571 | 6,344,110 | 61,826 |
| reviewer | 14 | 72,902 | 664,281 | 13,008 |
| **total** | 213 | 1,145,829 | 33,640,540 | 156,017 |

Total 34.9M tokens, of which 96 % are cache reads. The main session uses 57 %. Rounds: 2 spec reviews, 0 code reviews. CI
runs: 2, both red. Owner questions: 0 asked by design, 3 that the run would have asked. There were also 2 permission
prompts (`pnpm db:generate`, `pnpm pr:log`) that stopped the unattended run for hours (plan goal 5, vision V10). Run 1 got the brief before the `meting:tokens` directory fix. After the brief the run
also tried to land the PR, and had to be stopped.

Defects in the route that this run found, to fix before the next run:

1. The cloud route for generated schema files (`db:generate --from-pr`) fails on the checksum.
2. Project settings ask for permission on `pnpm db:generate` and `pnpm pr:log`, so a planned run is not unattended.
3. Test-first does not fit the hooks: the pre-commit lint blocks tests committed before their implementation, and the
   pre-push gate checks the working tree.
4. The delivery skill pushes toward landing even when the brief says the PR never lands.

Run 2, 18 December 2026 (draft PR #1486, closed without merge): **green**, the first accepted task. It continued the
session of run 1 after defect 1 was fixed (#1485), so its numbers include run 1 and it is not a clean run: the next
fresh run is the reference. Continuation message, condensed:

> The cloud schema route is fixed on main (PR #1485). Please continue the baseline run: merge origin/main into your
> feat/customers worktree; restore your work if it is not in the tree; commit what passes the hooks, push, and open a NEW
> draft PR so CI runs and `gate:slow (check:snapshot)` goes red; run `pnpm db:generate --van-pr <new PR number>`, commit
> the generated files, and continue until the draft PR is green. Hard limits: do NOT mark the PR ready, do NOT merge, do
> NOT run pr:merge. If a permission prompt blocks you, say which command it was and wait. At the end, run
> `pnpm meting:tokens ~/.claude/projects/-home-user-template --json` and send the result with the PR number, the number
> of CI rounds and the review rounds.

| Role | Calls | Input + cache creation | Cache read | Output |
|---|---|---|---|---|
| main | 269 | 592,910 | 60,574,367 | 105,005 |
| developer | 56 | 325,736 | 7,180,131 | 35,768 |
| tester | 43 | 433,571 | 6,344,110 | 61,826 |
| reviewer | 50 | 549,832 | 2,832,526 | 46,636 |
| **total** | 418 | 1,902,049 | 76,931,134 | 249,235 |

Total 79.1M tokens, of which 97.6 % are cache reads. The main session uses 77.5 %, the developer 9.5 %, the tester 8.6 %
and the reviewer 4.3 %. Rounds: 2 spec reviews and 5 code reviews (1 full, 4 on the fix diff). CI runs: 7 (2 on #1482, 5 on
#1486), so not first-time-right. Owner questions the run would have asked: 4. Two are fixed (defect 1, and the transcript
directory for `meting:tokens`); one is defect 3 (the build had to be set aside before the first push on the cloud migration
route); one is new: local Playwright 1.63 against 1.65.1 in the CI image hid a dialog focus bug until CI. Permission
prompts: two, a `gh api` read of check runs (denied, not retried) and a PR subscription; neither blocked the run.

How far these numbers represent the route: only as proof that it can end green, not as a baseline figure.

- The developer and tester rows equal run 1 exactly: in run 2 neither ran again. The main session made the CI fixes itself
  (36 edits, 216 Bash calls), which the route gives to the developer. The split per role is therefore distorted.
- The main session kept one context across both runs (average 227K tokens, at most 366K per call), so every call re-read a
  large context. That inflates its cache reads, and with them the total.
- Run 1's dead ends (the blocked schema route, the build set aside, the restore) are included.
- The owner approved two prompts in run 1 and the lead session stepped in twice (stop the landing, continue after the fix),
  so the run was not unattended (plan goal 5).
- Green CI and five code reviews say the feature works; nobody outside the run judged its quality. The review left seven
  non-blocking findings, one a workaround in a feature screen for a focus bug in the core dialog.

Further defect from this run:

5. The local Playwright version differs from the CI image, so an end-to-end failure shows only in CI.

Status before the next fresh run: 1 fixed in #1485. 2 half: the `db:generate` prompt is replaced by `pnpm pr:snapshot`
in #1488 (ADR 0119); the `pr:log` prompt was not explained then, because the role gate already released exactly that
form (ADR 0102) before run 1, so the next run records the form, the directory and the source of every prompt (run 3
below explains it). 3 in #1490 (the developer writes the skeleton first). 4 in the delivery skill (a PR that never lands
stops after the CI loop). 5 by the section "E2E in the cloud" in `docs/operations/agent-doorloop.md` (the CI jobs
`gate:slow (ui:check …)` are the e2e evidence in the cloud).

Run 3, 18 December 2026 (draft PR #1494, not merged): **green on 58f3d204**, the first clean accepted task and
the reference for the post-cleanup run. A fresh cloud session on a fresh branch got the brief verbatim, plus one note:
record the form, the directory and the source of every permission prompt. The lead session stepped in only to have the
owner approve three prompts.

| Role | Calls | Input + cache creation | Cache read | Output |
|---|---|---|---|---|
| main | 135 | 498,799 | 33,396,935 | 62,981 |
| developer | 46 | 373,062 | 3,522,886 | 29,180 |
| tester | 45 | 564,272 | 5,776,182 | 58,258 |
| reviewer | 35 | 227,014 | 1,752,570 | 36,076 |
| **total** | 261 | 1,663,147 | 44,448,573 | 186,495 |

Total 46.3M tokens, of which 96.4 % are cache reads. The main session uses 73.3 % (average context 251K tokens, at most
352K per call), the tester 13.8 %, the developer 8.5 % and the reviewer 4.4 %. Rounds: 1 spec review (one blocking
finding, seven small, all resolved before the build) and 2 code reviews (full, then the fix diff; no blocking findings).
CI runs: 3. The first ran on the test commit before the build and was red by design; it also served `pnpm pr:snapshot`.
The second, on the build, was red on five test defects and one build defect (focus not back on the opener after Escape).
The third was green. So the run was not first-time-right. Owner questions: 0.

Fixes that held: 1 (`pr:snapshot` made the schema files from CI), 3 (the tests were committed before the build and the
developer did not change them; the fix round after CI corrected five test defects), 4 (the run stopped at the green
draft) and 5 (the e2e focus defect showed in CI, as documented, and was fixed).

Permission prompts: three, and each stopped the unattended run until the owner approved it in that session. All three
came from an `ask` rule in the project settings (source `projectSettings`), not from the role gate:

- `pnpm new:resource customers --rollen user,admin`, which blocked the run for about an hour;
- `pnpm pr:snapshot 1494` at 12:25, under seven minutes;
- `pnpm pr:log 1494` at 12:56, the exact form the role gate releases (ADR 0102).

This explains the open `pr:log` prompt of run 1 (defect 2): an `ask` rule in `.claude/settings.json` prompts even where
the role gate allows the command. In this run the session's own report says no prompt appeared: it did not see the
prompts shown to the owner, so the lead session recorded them from the run's events. Two refusals were not worked
around: a `gh api` read of check runs (a `deny` rule; run 2 counted the same event as a prompt) and `pnpm pr:log` with
an extra argument (the role gate).

Defects found by this run, for the cleanup round:

6. The `ask` rules for `pnpm new:resource`, `pnpm pr:snapshot` and `pnpm pr:log` stop an unattended run (plan
   stage B1).
7. In the shallow cloud clone the pre-push gate is red on `blame-ignore-revs`; `git fetch --unshallow origin main` fixed it.
8. A session cannot report its own permission prompts, so a measured run needs the lead session to read them from its events.

Status before run 4: 6 fixed on 2026-12-18, the four `ask` rules are gone from `.claude/settings.json` (plan stage B1
step 1a, #1498; ADR 0102 and 0119 revised). The `check-runs` deny, which refused the `gh api` read of run 3, is narrowed
to writes (plan stage B1 step 1b, #1501).
