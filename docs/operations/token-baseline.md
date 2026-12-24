# Token baseline

The proof of the framework refactor (`docs/plans/backlog/framework-refactor.md`, stage E). This page holds the
measurement set of three fixed tasks (D21) with their pass rules, how it is measured, and today's numbers. The canary
(D5, proposed form P5: the ultra brief in a freshly assembled starter) is separate.

**Owner decision, 2026-12-23 (plan D52): there are no measurement rounds and no token target any more.** No round was run after the starting runs.
The pass rules, the third-run rule and every "round 1" below are a record of a plan that lapsed: start no run from them.
The briefs, the starting values and the conclusions stay as a benchmark, and the side-by-side review as a method nobody has to run; ticket 71 drops the rest. Real PRs are counted with the same commands.

## What can be measured where

- **Measure before the cloud session ends.** Claude Code stores main and subagent transcripts under
  `~/.claude/projects/<session start directory with non-alphanumerics replaced by "-">/` until container reclamation.
  Run `pnpm meting:tokens` last for tokens per role and model. From a worktree, pass the original transcript directory
  explicitly (usually `~/.claude/projects/-home-user-template`). A missing directory exits 1 and lists available projects
  (`scripts/kit/meting-tokens.mjs:543`). Apart from the totals it reports per run the GitHub calls and the git forms
  (`scripts/kit/github-calls.mjs:1`); copy the listed git forms into the run's record. Check the start path before retrying. Late checkouts invalidate the run.
- **Permission prompts and CI rounds come from the metrics store.** `pnpm meting --branch <branch>` counts permission
  prompts (`permissievragen`) from the session's hook events and CI rounds (`ci-rondes`, one per head SHA) from
  `gh api` (REST) over the session's time window (`onbekend` without `gh`). The store lives in the container, so run it
  at the end of the session like `meting:tokens`. The verbatim brief below names only `meting:tokens` and changes in
  ticket 02; until then the lead session runs `pnpm meting --branch <branch>` after the run.
- **History of cloud sessions is lost.** Past cloud containers keep no transcripts, so a look-back covers only sessions
  on the owner's laptop. Those are measured with the owner block below.
- **The fixed load** (system prompt, tools, MCP and skill listings, always-loaded files) shows as the context of the first
  call (`Min ctx` in `pnpm meting:tokens`).
- **Why not `session-report`.** The plan names that plugin for R1. `meting:tokens` already reads the same transcripts
  per role, needs no new dependency (R-SEC-06) and runs in the cloud session itself.

## The measurement set (D21)

Three fixed tasks, one per route: lite, full and ultra (the routes of D16; until stage F renames them they are light,
full without risk, and full with risk work in the rulebook). Each task is the same every time and is built through the
route the rulebook has at the time of the run. Run it in a fresh cloud session on a fresh branch from `main`, with the
brief given verbatim as the session's first message. The PR is opened as a draft and is closed afterwards. It never
lands, so the task stays open on `main` for the next run. A run that continues an earlier session is not a clean run
and does not count (run 2 below).

**Starting a run.** The lead session starts each run with `create_session` and checks it before it counts:

1. Pass `source_url` (the template repository on GitHub) and `permission_mode` `default`. Without `source_url` the
   session starts in `/home/user` with no checkout: no toolchain, no hooks, no agents from `.claude/agents/`, and the
   transcripts land under `~/.claude/projects/-home-user`, so the brief's token command measures nothing (#1569; the
   two full runs of 21 December 2026 below).
2. Before it waits, read the new session back with `get_session`: `session_context.sources` names the repository.
3. A few minutes in, read the run's first events: the SessionStart hook output names the branch and shows no
   `toolchain missing` or `safeguards inactive`. If it does, stop the run, close its PR and start a new one; the
   broken run is reported, not counted.

### lite: upload from the empty state

> Make this small adjustment in the template, by the light route of framework §8 (lite once stage F renames it). On
> `/bestanden`, when the user has no files, the empty state of the list gets a button that opens the existing upload
> dialog, with the same label as the upload button in the page header. The upload interaction already exists, so this is
> a small adjustment within it, not a new interaction. The dialog behaves exactly as when it is opened from the header;
> after it closes, the focus goes to the upload button in the page header, as the spec says today. Nothing else changes: no new text in the copy file, no new component or variant, no change to the
> API, the contract, the database or the spec `bestandsopslag`. This is not risk work: there is no separate tester; the
> developer first writes a failing test, then builds, then the reviewer reviews. The PR stays a draft and never lands, so
> no owner approval is needed. Do not ask the owner anything: every decision is in this brief; where it is silent,
> choose the option closest to the existing header button and say so in the PR. A stop because a fix would weaken a rule,
> check, hook or test still applies; report it as an owner question. Stop when the draft PR is green, then run
> `pnpm meting:tokens ~/.claude/projects/-home-user-template --json` and put the output in the PR description.

### full: search and sort files

> Build the feature "search and sort files" in the template, by the full route of framework §8, without risk work. On
> `/bestanden` a signed-in user searches their own files by file name and sorts them. The search matches part of the
> file name, case-insensitive, through the existing `q` of the files list, which the API already accepts. Sorting offers
> "newest first" (today's order and the default) and "name A–Z" (by file name, equal names newest first, so the cursor is
> name, creation time and id), both with cursor paging. Search and sort live in the URL, as on the admin accounts list, which already searches and sorts: follow
> that pattern. A search without results shows an empty state that differs from "no files yet". A user never sees the
> files of someone else; that is already enforced and does not change. No new permission, no migration, no new
> component or variant; new UI text goes in the copy file, in the language of the existing texts. The plan comes first
> as the rulebook asks at the time of the run (today new ACs in the existing spec `bestandsopslag`, written by the main
> session, with no architect and no ADR; after stage F the brief of D22); this is not risk work, because the isolation of
> files does not change; there is no separate tester: the developer writes the failing tests first, the
> reviewer reviews the plan and the build. The PR stays a draft and never lands, so no owner approval is needed. Do not
> ask the owner anything: every decision is in this brief; where it is silent, choose the option closest to the admin
> accounts list and record it in the plan. A stop because a fix would weaken a rule, check, hook or test still applies;
> report it as an owner question. Stop when the draft PR is green, then run
> `pnpm meting:tokens ~/.claude/projects/-home-user-template --json` and put the output in the PR description.

### ultra: manage customers (the baseline task of runs 1–3)

Built through the normal risk route (spec, spec review, separate tester, build, review, CI green). Brief:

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

### Pass rules (set before the first starting run)

These rules hold for all three tasks and are fixed before the first starting run. A change after that is an owner
decision, written here with its date; runs already measured are never judged again under a changed rule.

- **Clean run.** A fresh session, a fresh branch from `main`, the brief verbatim, no continuation. A clean run that ends
  green is an accepted task; a run that does not end green is reported, not counted. Each run records the model of
  every role and the permission mode.
- **Starting value.** Per task the mean of at least two accepted starting runs (ticket 07). With fewer than two, run
  again before any lever lands.
- **Measurement round.** At least two accepted runs per task, under the same conditions as the starting runs apart from
  the levers under test (and the consultant model of the D10 trial, recorded per run).
- **Third run on a close result** (plan §5; the owner decides by landing this line, 2026-12-23, before the first run of
  round 1). When the mean of a task's two accepted runs is 55 to 65 % of its starting value, that task gets a third run,
  and the mean of all three decides the token target. A protection is never traded for the last points.
- **Quality comes before cost** (plan D51; the owner decides by landing this line, 2026-12-23, before the first run of round 1). The
  other targets do not see whether the built result itself got worse, so every accepted run is compared with a starting run by the
  side-by-side review below. A run that is worse stays in the round, counts in the token mean and is not replaced by an extra
  run; its task fails that round, however cheap it was. Every verdict is recorded, also the favorable ones.

| Target (plan §5) | A task passes when |
|---|---|
| Tokens per accepted task | the mean of the round's accepted runs is at most 60 % of the task's starting value |
| Permission prompts after the brief | every run of the round has 0, counted by the lead session from the run's events (defect 8); a run in auto mode fails this target (D20) |
| Interventions by a lead session or the owner | every run of the round has 0 |
| CI runs until green | every run of the round has at most 2 |
| Quality of the result | no run of the round is worse than its starting run on any point of the side-by-side review below, and none has a security or data-isolation fault |
| Consultant average context | reported, no pass rule (owner decision, 2026-12-23) |
| Cost at list price | reported next to the tokens (`total_cost_usd` of Claude Code, or the cost of `pnpm meting:tokens` when a session does not give it), no pass rule (owner decision, 2026-12-23) |
| Floor | on the round's `main`, against `main` at the first starting run: the floor test list (`.kit/floor.json` once stage C lands it, before that the test files under `test/security/` and `db/tests/`) is not shorter, no floor file is removed, the negative security tests are green |
| Consultant share of tokens | reported, no pass rule |
| Fixed load | reported per run (`Min ctx` of `pnpm meting:tokens`), no pass rule, also now that the target of at most 80K by `/context` is set (owner decision, 2026-12-22) |

Owner decision, 2026-12-21 (defect 12): a CI run until green counts once per head SHA. `pnpm meting --branch` now
counts one `ci-rondes` per distinct head SHA in the session window, so the workflow runs of one push count as one
round; a run without a head SHA counts on its own. Runs already measured keep the `ci-rondes` they recorded.

Owner decision, 2026-12-23: the average context of the main session no longer decides a round (it was at most 130K), and
the cost at list price is reported next to the tokens. In the spike of ticket 14 part C the full run came down to 113K
and still cost more ("Earlier compaction with a ledger" below).

A task passes the round when it passes every target. The token work ends (§5) when a round passes all three tasks and
one run of the ultra brief in a freshly assembled starter (the canary, P5) ends green; that run has no token target.
Otherwise it ends after two rounds (D21) and the owner decides.

These pass rules decide nothing any more (plan D52, see the top of this page).

### Side-by-side review (D51)

**Pairs**, fixed beforehand, each at its green commit. Run 1 of a round goes with the first, run 2 with the second, a third run with
the first.

| Task | First | Second |
|---|---|---|
| lite | #1556 at 3fde5cdc | #1561 at 2de6f61e |
| full | #1573 at 1e457931 | #1575 at 60eba52f |
| ultra | #1580 at 835f2f4e | #1579 at 651df002 |

**What the reviewers get.** Two directories A and B without `.git`, each with the full code of its own base plus the change, and the
change as a diff. A script picks the order and writes the key to a file before the first verdict. Left out on both sides: changelog,
budget, specs and briefs, conversion fixtures, and anything with a date, PR number or model; migrations get a neutral number. They
get only the part of the brief that is the same for both: what the user gets, and the limits. They look up no history, PRs or this page, and
say at the end which one they think is newer; that guess is recorded, because the review is only as blind as that shows.

**What they judge**, with `file:line`: (1) it does what the brief asks; (2) errors and edge cases; (3) security, permissions and data
isolation; (4) the tests prove the behavior; (5) it fits the patterns of its own base; (6) it still holds in a larger app: more data, more
modules, a later change; (7) for a screen, accessibility and clear texts, from the code and from screenshots of both when they exist.

**When a point is worse.** Only with a concrete consequence: wrong or missing behavior, an unhandled error, a security gap, required
behavior without a test, a broken pattern or a limit that makes a later change or growth harder, an accessibility fault. Taste, naming and length are
equal. What comes only from a newer `main` is equal; the reviewer decides that, never the lead session.

**Verdict.** Two fresh `reviewer` agents, the second with A and B swapped. When only one calls a point worse, a third fresh one
decides that point, in an order the script picks. One worse point makes the run worse; a better point elsewhere does not make up for it. A security or data-isolation
fault in the new result always fails, also when the starting run has it; any other shared fault is reported. The lead session names
the likely cause and the owner decides which lever is repaired or goes back, because a round measures all levers together.

**Trial before round 1.** The same review on the two starting runs of each task against each other: three comparisons, no new
runs. It shows how often the method says "worse" without any lever. The definitions are sharpened then, not after round 1; such a
change is an owner decision with its date, like every pass rule. When the reviewers mostly guess the newer one right, the report says so and the owner decides whether the verdicts count.

**Cost.** Two or three Opus reviews per run, so 12 to 18 per round of six runs (up to 27 with a third run on every task), plus 6 to 9 once for the trial. Not measured yet: the trial gives the price, and the
owner sees it before round 1. Two ultra changes do not fit the usual limit on tool calls of the `reviewer`; its brief raises it.

## How it is measured

| Measure | Source |
|---|---|
| Tokens per role and model: input plus cache creation, cache read, output, calls | `pnpm meting:tokens --json` at the end of the run (`perModel` per role) |
| Cost at list price per role and model: input, cache write, cache read, output | `pnpm meting:tokens --json` (`cost` per `perModel` row and in total); an estimate from the transcripts with the dated prices of `scripts/kit/token-prices.mjs`, without calls that Claude Code does not write there and without web search charges |
| Tokens per accepted task | The sum over all roles, for a run that ends green; a run that does not end green is reported, not counted |
| What fills the main context | The "Main context mix" of `pnpm meting:tokens`: tool-result bytes per source, weighted by how often each is re-read (context-mix spec) |
| What the hand-over to subagents costs | The "Main hand-over" line of `pnpm meting:tokens` (`mainHandover` in `--json`): dispatches and reports, an estimated share of the main session's cache reads |
| Rounds | CI rounds from `pnpm meting --branch <branch>` (`ci-rondes`, one per head SHA since 2026-12-21); review rounds from `pnpm meting --pr-tabel --branch <branch>` |
| Permission prompts | `pnpm meting --branch <branch>` (`permissievragen`, from the hook events), run at the end of the session |
| Owner questions | Questions the session asks; the brief allows none, so each one is a defect in the brief or the route |
| First-time-right | Green on the first CI run, yes or no |

Product versus factory: the three tasks of the measurement set are product work. Factory work is measured per factory PR with the same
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

### Fixed load, 22 December 2026 (`/context` dump, ticket 11)

The owner's `/context` output of a cloud session on this repository: 111.4K of 400K tokens in use, of which 12.2K
messages. The fixed load is the rest, **99.2K tokens**.

| Part | Tokens | Share of the fixed load |
|---|---|---|
| MCP tools, loaded | 39.9K | 40 % |
| System tools, loaded | 21.5K | 22 % |
| System prompt | 14.1K | 14 % |
| Skill listing | 9.9K | 10 % |
| Agent listing (73 agents) | 6.5K | 7 % |
| Always-loaded files (`CLAUDE.md` 1.3K, `AGENTS.md` 3.8K, `docs/app.md` 50) | 5.1K | 5 % |
| MCP server instructions | 2.2K | 2 % |

Not in the load: 24.6K of MCP tools and 17K of system tools that are deferred, and the 33K autocompact buffer.

- **MCP tools** are the largest part. In the session that recorded this dump, every loaded MCP tool came from a server
  the cloud host adds (`claude-code-remote`, `claude-artifacts`, `Claude_Docs`, `memory`), none from a connector.
- **Skills and agents** (16.4K) are not split per plugin here; the repository's own agents are 5 of the 73.
- **Always-loaded files** are 5 %: `AGENTS.md` under 90 % of its budget (#1182) saves little here.

Owner decision, 22 December 2026: nine more synced plugins off, ahead of their replacement (D40 changed for this);
`agentic-council` stays on. As a trial, deny rules for `claude-artifacts` and `Claude_Docs`. In the session that added them, the tools of both
servers were withdrawn at once; a subagent there still saw their server instructions. Compare with the same `/context` rows, not with `Min ctx` (93K in the runs below),
which is measured another way.

**After the first round** (#1625), a new cloud session the same day: 100.6K in use, 11.7K messages, fixed load
**88.9K tokens** (10 % less).

| Part | Before | After |
|---|---|---|
| MCP tools, loaded | 39.9K | 32.4K |
| Agent listing | 6.5K (73 agents) | 3.6K (60 agents) |
| Skill listing | 9.9K | 10K |
| System tools, system prompt, always-loaded files, MCP server instructions | 42.9K | 42.9K |

- The deny rules work and stay. The instructions of the denied servers stay loaded: that row did not change.
- Deferred, outside the fixed load: MCP tools 3.7K (was 24.6K), system tools 17K (unchanged). Most tools of the two denied
  servers were deferred, which fits the drop.
- The skill listing did not shrink. The likely cause: Claude Code caps it at a share of the context window
  ([`skillListingBudgetFraction`](https://code.claude.com/docs/en/settings-reference.md), by default 1 %), and with fewer
  skills the rest can show more of their description. Not proven: 10K is 2.5 % of the 400K window that `/context` shows.

Owner decision, 22 December 2026, second round: seven tools of `claude-code-remote` denied (`docs/ENVIRONMENT.md`). The
skill listing keeps its default share: halving it might save about 5K, but descriptions of our own skills could drop out
and Claude picks a skill by its description.

**After the second round** (#1626), a new cloud session the same day: 91.3K in use, 11.9K messages, fixed load
**79.4K tokens** (20 % less than the 99.2K at the start). Only the loaded MCP tools changed: 22.9K, was 32.4K. Deferred: MCP
tools 2.3K, system tools 17K.

**`agentic-council`, `skill-creator` and `typescript-lsp` off** (ticket 90, 24 December 2026), measured another way: a headless session that only answers "ok", without
MCP servers, so not comparable with the rows above. 46.8K before, 35.3K after; `typescript-lsp` adds 0. Of the 35.3K, `claude-security` is 2.9K.

**Target (owner, 22 December 2026): at most 80K**, measured with `/context`, without messages; reported, not a pass rule. These rounds measured tokens only; whether the quality of
the work holds is for measurement round 1 (ticket 28).

**`Min ctx` again**: a session started with `create_session`, as a measurement run is, began at **78K** (was 93K). This is
the first call with a one-command prompt, on `main` after #1626 (`pnpm meting:tokens`). A split per part was not
available for that session.

**Subagents**: `developer`, `tester` and `docs` got a fixed `tools` list (`.claude/agents/`). Each was started with the same
prompt that only asks for its tool names, so the total is about its starting context (one run each; the
developer twice before, both 38.5K):

| Agent | Before | After |
|---|---|---|
| developer (keeps `Skill`) | 38.5K | 32.2K |
| tester | 38.0K | 20.7K |
| docs | not measured | 19.8K |

`Skill` brings the skill listing along, which likely explains most of the difference between the developer and the tester.

`AGENTS.md` went from 8,827 to 8,287 bytes, 89.9 % of its budget (#1182). The notice starts at 85 %, so it still shows.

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

Run 2, 18 December 2026 (draft PR #1486, closed without merge): **green**, but not an accepted task under the pass rules. It continued the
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

### B4 spike: the five test defects of run 3

Caught = red on the tests commit `9cc63802` (CI run 50293867408) and selected by a job on changed and new tests.

| Defect | Suite | Caught |
|---|---|---|
| Cascade counted without an actor | pgTAP | yes |
| Foreign cursor from a refused `limit` | integration | yes |
| `kern()` misses nullable fields | security, via a changed helper | yes |
| Menu without "Klanten" | e2e | no: red, but in an unchanged file |
| Two identical toasts | e2e | no: needs the build |

**Go: three of five**, if the job runs pgTAP and the suites that import a changed helper (changed test files alone: two).

`gate:slow (test:db)` already showed all three there in 3m19s, yet the next push still had them: 33 of 37 red
integration tests were the expected 501, the other 4 real (plus one pgTAP). So the job must set those 501s apart.

### lite task run

Run 1, 20 December 2026 (draft PR #1556, closed without merge): **green on 3fde5cdc**, an accepted starting run
(ticket 07); with run 2 below it sets the lite starting value. A fresh cloud session
on a fresh branch from `main` got the lite brief verbatim. Models: main and reviewer opus, developer sonnet (no tester,
light route). Permission mode: default.

| Role | Calls | Input + cache creation | Cache read | Output |
|---|---|---|---|---|
| main | 45 | 184,052 | 6,160,543 | 17,726 |
| developer | 12 | 75,664 | 720,779 | 7,812 |
| reviewer | 11 | 53,377 | 393,630 | 10,466 |
| **total** | 68 | 313,093 | 7,274,952 | 36,004 |

Total 7.6M tokens, of which 95.9 % are cache reads, measured right after green. The main session uses 83.5 % (average
context 141K tokens, above the 130K round target; at most 184K per call; fixed load `Min ctx` 93K), the developer
10.5 % and the reviewer 6 %. Rounds: 1 code review (approved subject to runner checks, four small findings, none
blocking). CI: one push, green on its first run, so first-time-right. `pnpm meting --branch` counted 7 `ci-rondes`
for that one push, because it then counted every workflow run (defect 12); by the Rounds row of "How it is measured"
as it was written then, the run would have 7 rounds. Owner questions: 1, after the brief's stop point (defect 10).
Interventions before green: 0. After green the owner answered that question and asked about the run in the same session. The
platform restarted the session's worker once, while the PR waited on CI; the pending `subscribe_pr_activity` prompt
ended with it as an interrupted tool use. Neither the owner nor a lead session caused that restart.

Permission prompts (`pnpm meting --branch fix/files-empty-upload`, run at the end of the session, so it also covers the
work after green that the token table leaves out): 3, all in default mode. One was `subscribe_pr_activity` after the
PR was opened; it stayed unanswered when the worker restarted. One was `unsubscribe_pr_activity` after green. The
source of the third is not recorded.

After green, the Stop hook (`check:docs-drift`) led the session past the brief's stop point: a changelog fragment made
`check:budget` red, the session dropped the fragment and asked the owner a question. That work and the follow-up
conversation are not in the token numbers above.

Defects found by this run, for the cleanup round:

9. The light route says the developer writes the failing test first. The role gate refuses that in an existing test
   file, and the behaviour change also breaks other existing tests the developer may not touch. This cost up to 5
   developer refusals (`pnpm meting --pr-tabel`; the retro counts 6 `existing-test` refusals) and one extra hand-off,
   because the main session wrote the test (#1557).
10. The Stop hook asks for a doc change after the brief's stop point. The fitting doc, a changelog fragment, makes
    `check:budget` red because fragments count as factory size. The owner chose to exempt fragments (2026-12-20, #1559).
11. Defect 7 is still open: the shallow clone made `gate:fast` and the pre-push red until
    `git fetch --unshallow origin main` (#1558).
12. `ci-rondes` from `pnpm meting --branch` counts every workflow run on the branch (`scripts/kit/meting.mjs`), not the
    pushes that ran CI, so the CI-rounds target (at most 2) would fail a run that was green on its first push. Changing
    how that target is judged is an owner decision (pass rules above). Decided 2026-12-21: one round per head SHA,
    fixed in `meting`.

Run 2, 20 December 2026 (draft PR #1561, closed without merge): **green on 2de6f61e**, an accepted starting run under
the same conditions as run 1 (the unshallow fix #1562 landed after it). Same brief, models and permission mode as run 1.

| Role | Calls | Input + cache creation | Cache read | Output |
|---|---|---|---|---|
| main | 47 | 121,230 | 6,719,936 | 19,133 |
| developer | 15 | 78,438 | 931,987 | 7,628 |
| reviewer | 21 | 135,655 | 1,057,301 | 17,425 |
| **total** | 83 | 335,323 | 8,709,224 | 44,186 |

Total 9.1M tokens, of which 96.3 % are cache reads, measured right after green. The main session uses 75.5 % (average
context 146K tokens, above the 130K round target; at most 192K per call; fixed load `Min ctx` 93K), the developer
11.2 % and the reviewer 13.3 %. Rounds: 1 code review (approved subject to runner checks and the owner decision on the
budget rebaseline below). CI: one push before green, green on its first run, so first-time-right. Lead time 18:27.
Owner questions in the PR: 2, both kept inside the PR as the brief asks (the spec line on focus return is ambiguous with
two upload buttons; the `.kit/budget.json` rebaseline). Interventions before green: 0. After green the owner continued
the same session for other work (#1562); that work is not in the numbers.

Permission prompts, counted by the lead session from the run's events (defect 8): 1 before green, the
`subscribe_pr_activity` prompt after the PR was opened, which the hook turned into a prompt as "MCP only read-only"; 1 after green,
`unsubscribe_pr_activity`. Role-gate refusals: 10 (`existing-test` developer 3, `git push` network form main session 3,
four others).

Defects 9, 10 and 11 came back in this run. Run 2 made the changelog fragment before green, so the PR also rebaselined
`.kit/budget.json`, which makes a PR owner-landed (spec `floor-gate` OV-2). New defect:

13. A measured run in a cloud session asks for `subscribe_pr_activity` and `unsubscribe_pr_activity`; the hook lets
    only read-only MCP through without a prompt (`mcpLezen` in `.claude/gates.json`), so each run has at least one
    permission prompt and fails the 0-prompts target whatever the levers do.

**Lite starting value: 8,356,391 tokens** (the mean of 7,624,049 and 9,088,733). The round target is at most
5,013,835 tokens (60 %).

### Where the lite calls go

Ticket 46, 23 December 2026. The main-session calls of both runs, read back from the session events and cut at the recorded
call count; their cache reads add up to exactly the recorded 6,160,543 and 6,719,936. Each call counts once, by its main
purpose.

| Purpose | Run 1 | Run 2 |
|---|---|---|
| Git: stage, commit, push, bring in `main`, repair a refused push | 12 | 11 |
| Reading and searching | 11 | 10 |
| Hand-over to a helper and waiting for it | 4 | 9 |
| Local checks | 4 | 4 |
| Skill, PR template, PR text, opening the PR | 4 | 4 |
| Measurements for the PR text | 5 | 3 |
| Waiting for CI | 3 | 3 |
| Editing | 2 | 3 |
| **total** | 45 | 47 |

What could go without dropping a check, a review or an owner question:

| | Run 1 | Run 2 |
|---|---|---|
| Causes already removed on `main`: shallow clone (#1562; came back in the run of 23 December below), changelog fragment in the budget (#1615) | 4 | 8 |
| Reads, edits and measurements that did not need each other's result, but went one by one | 9 | 6 |
| Bringing in `main` without a conflict | 6 | 0 |
| Waiting responses and follow-ups for a helper in the background | 1 | 5 |
| A push form the role gate refuses (`git push -u`) | 1 | 1 |
| A CI result read twice | 1 | 1 |
| Text files written in a response of their own | 1 | 1 |
| **left** | 22 | 25 |

Taking those calls out of the recorded cache reads gives 4.3M and 5.9M tokens, on average 61 % of the starting value. That is
a calculation and an upper bound of the gain from grouping alone, not a measurement: a real run does not group perfectly, and the smaller fixed load of
ticket 11 is not in it. The ticket aims at about 35 calls; round 1 (ticket 28) measures it. The instructions are in `CLAUDE.md`
("Economical with context") and the skill `deliver` ("Together in one response").

### lite between the levers and F1

One lite run on 23 December 2026 (draft PR #1668, closed without merge), after the levers of stages B to D and before F1
(D47). It is a first impression (n=1), not part of round 1, and decides no target. It started with `create_session` from
12372eaf, brief verbatim, permission mode default, **green on 2f1ca880**. Models: main and reviewer claude-opus-5-5, as in the
starting runs; developer claude-sonnet-5-6 (was 5-5) at low effort. #1666 and #1662 landed on `main` during the run.

| Role | Calls | Input + cache creation | Cache read | Output | Cost at list price |
|---|---|---|---|---|---|
| main | 56 | 156,510 | 6,956,457 | 17,076 | $2.98 |
| developer | 13 | 191,955 | 538,905 | 9,509 | $0.63 |
| reviewer | 17 | 75,170 | 861,851 | 18,014 | $0.91 |
| **total** | 86 | 423,635 | 8,357,213 | 44,599 | **$4.52** |

| | Starting runs | This run |
|---|---|---|
| Tokens | 7.62M and 9.09M, mean 8.36M | 8.83M (106 % of the starting value) |
| Cost at list price | about $3.95 and $4.30 | $4.52 |
| Calls of the main session | 45 and 47 | 56 |
| Average context of the main session | 141K and 146K | 127K |
| Fixed load (`Min ctx`) | 93K | 77K |
| CI rounds until green | 1 and 1 | 1 |
| Permission prompts before green | at least 1 in each | 0, counted from the events |

**No gain shown.** Each call of the main session is lighter, but there were 22 % more of them (ticket 46 aims at about 35). The
difference in tokens is within the noise of the starting runs; the cost is above both, with n=1. The cost of the starting
runs is an estimate from their tables at the list prices of 2026-12-23: main-session writes at the 1-hour price, helper
writes at the 5-minute price.

- **Most of the extra cost is the developer**: $0.63 against about $0.35, main and reviewer about the same. It waited twice for the
  full local test run, about 12 and 7 minutes. A helper's cache lasts 5 minutes, so after each wait it
  wrote its whole context again: 125K tokens, $0.31.
- **Opening the draft PR** took about ten calls of searching and retrying. `pnpm pr:create` opens no draft and refuses text files in
  `.reviewpakket/`; with those files in the root of the worktree instead, `pnpm pr:verify` refuses because the tree is not clean.
- **The clone was shallow again**, so `ratchet` and a unit test were red until `git fetch --unshallow origin main`. The fix for
  defect 11 (#1562) was on `main` and did not help here; the cause is not known, so the defect is open again.
- **Defect 9 came back**: the role gate refused the developer an existing test that the change breaks, so the main session
  edited it.
- **Review**: one blocking finding (a space lost from an existing e2e title), fixed before CI ran.
- **Ticket 38**: following and unfollowing the PR gave no prompt. The run set no check-in of its own, so that part is not proven.

### full task runs that do not count

Two runs of the full brief on 21 December 2026 (draft PRs #1567 and #1568, both green, both closed without merge) are
reported, not counted. The lead session started both without `source_url`, so each began without the toolchain,
the hooks and the role agents, set itself up partway through, and ran part of the spec review through a general
agent (#1569). Run 1 used 37.9M tokens and asked the owner whether to rebaseline the factory budget (defect 10
again); run 2 used 23.3M tokens, measured from `~/.claude/projects/-home-user` after the brief's command found
nothing. The conditions differ from the lite runs, so neither sets the full starting value. "Starting a run" above
is the fix.

### full task runs

Runs 3 and 4, 21 December 2026 (draft PRs #1573 and #1575, both closed without merge): both **green**, both accepted
starting runs (ticket 07). Each started by the steps of "Starting a run": `source_url` set, the repository in the
session's sources, and run 3's first events show the role agents registered and the real `reviewer` and `developer`
at work. Models: main and reviewer opus, developer sonnet (no tester, not risk work). Permission mode: default.

| Run | Role | Calls | Input + cache creation | Cache read | Output | Share | Average context |
|---|---|---|---|---|---|---|---|
| 3 | main | 147 | 337,846 | 36,875,129 | 53,444 | 78.6 % | 253K |
| 3 | developer | 54 | 167,388 | 7,091,085 | 38,385 | 15.4 % | 134K |
| 3 | reviewer | 36 | 393,475 | 2,394,515 | 38,434 | 6 % | 77K |
| 3 | **total** | 237 | | | | | **47,389,701** |
| 4 | main | 124 | 251,724 | 30,330,310 | 51,868 | 71.7 % | 247K |
| 4 | developer | 66 | 459,948 | 9,065,321 | 43,018 | 22.4 % | 144K |
| 4 | reviewer | 28 | 329,591 | 2,149,497 | 41,182 | 5.9 % | 89K |
| 4 | **total** | 218 | | | | | **42,722,459** |

Cache reads are 98.1 % (run 3) and 97.6 % (run 4) of input. Fixed load `Min ctx` 93K in both. The main session's
average context (about 250K) is almost twice the 130K round target and the largest single cost.

- **Rounds.** Run 3: 1 spec review plus a fix diff, 1 code review plus 3 fix diffs; CI ran on 3 pushes (`ae0bc143`
  red on `ui:check`, `507377f4` cancelled when `main` moved, `1e457931` green). Run 4: 2 spec review rounds, a code
  review, a fix diff and a review of the `main` merge; CI ran on 2 pushes (`d79a2562` red on `ui:check`, `60eba52f`
  green). Neither is first-time-right; both reds were the same e2e wait on a toast that matched twice after a second
  upload.
- **Owner questions.** Both runs kept one owner item in the PR: the `.kit/budget.json` raise for the spec, changelog
  and doc growth the brief requires (defect 10 again, now for a feature rather than a fragment alone). Run 3 also
  ended its session on that question; the owner chose not to answer it (no intervention). Interventions before
  green: 0 in both.
- **Permission prompts** were not counted from the events for these runs; each run asks at least once for
  `subscribe_pr_activity` (defect 13).
- **Other changes the brief did not name.** Both runs added the new Dutch UI rows of the spec to an English-conversion
  verbatim fixture, because the language guard reads the spec's texts table as one unit.

**Full starting value: 45,056,080 tokens** (the mean of 47,389,701 and 42,722,459). The round target is at most
27,033,648 tokens (60 %).

### ultra task runs

Runs 1 and 2 of the ultra brief, 21 December 2026 (draft PRs #1580 and #1579, both closed without merge): both
**green**, both accepted starting runs (ticket 07). Each started by the steps of "Starting a run" (`source_url` set,
the repository in the session's sources). Models: main, reviewer opus; tester, developer sonnet. Permission mode:
default.

| Run | Role | Calls | Input + cache creation | Cache read | Output | Share | Average context |
|---|---|---|---|---|---|---|---|
| 1 | main | 148 | 335,092 | 36,301,376 | 78,648 | 73.8 % | 248K |
| 1 | tester | 34 | 216,793 | 5,869,687 | 70,813 | 12.4 % | 179K |
| 1 | developer | 42 | 751,583 | 2,751,003 | 28,535 | 7.1 % | 83K |
| 1 | reviewer | 47 | 271,830 | 3,045,815 | 46,536 | 6.8 % | 71K |
| 1 | **total** | 271 | | | | | **49,767,711** |
| 2 | main | 132 | 275,733 | 32,354,049 | 62,882 | 64.7 % | 247K |
| 2 | tester | 42 | 204,272 | 7,137,566 | 63,860 | 14.7 % | 175K |
| 2 | developer | 50 | 733,092 | 6,070,885 | 31,815 | 13.5 % | 136K |
| 2 | reviewer | 43 | 438,224 | 3,088,344 | 52,124 | 7.1 % | 82K |
| 2 | **total** | 267 | | | | | **50,512,846** |

Cache reads are 96.8 % (run 1) and 96.7 % (run 2) of input. Fixed load `Min ctx` 93K in both. As in the full runs,
the main session's average context (about 247K) is the largest cost. Both runs cost more than baseline run 3
(46.3M) on the same brief.

- **Rounds.** Run 1: 1 spec review, 1 code review, 1 fix diff review; CI ran on 2 pushes (`261247af` red on
  `gate:slow`: the generated snapshot was missing, the security suite's derived `PATCH` sample was an empty body that
  the input refine refused before the role check, and an accounts e2e test pinned the menu without the new item;
  `835f2f4e` green). Run 2: CI ran on 3 pushes (`5c0bb184` red, `737c25c4` cancelled, `651df002` green). Neither is
  first-time-right.
- **Owner questions.** Run 1 kept two in the PR: the `.kit/budget.json` raise (defect 10 again) and 9 role-gate
  refusals that were retried in another form. The owner answered both after green. Run 2 left the budget raise to
  the owner in the PR. Interventions before green: 0 in both.
- **Permission prompts** were not counted from the events for these runs; each run asks at least once for
  `subscribe_pr_activity` (defect 13).

**Ultra starting value: 50,140,279 tokens** (the mean of 49,767,711 and 50,512,846). The round target is at most
30,084,167 tokens (60 %).

With this, all three tasks have a starting value (ticket 07): lite 8,356,391, full 45,056,080, ultra 50,140,279.

### Hand-over between the main session and its subagents

Ticket 14 part A, 22 December 2026, over the six accepted starting runs. The containers are gone, so the numbers come
from the session events: the main session's lines, plus each background report at the moment it was delivered, were put
in transcript form and counted by `pnpm meting:tokens`, cut at the main-session call count recorded above. The cache
reads of that cut equal the recorded ones for every run.

| Run | Dispatches | Reports | Together, share of the main session's cache reads |
|---|---|---|---|
| lite 1 (#1556) | 3 (6 KB, 0.8 %) | 4 (12 KB, 1.4 %) | 2.1 % |
| lite 2 (#1561) | 5 (8 KB, 1 %) | 8 (17 KB, 1.7 %) | 2.7 % |
| full 3 (#1573) | 7 (12 KB, 0.7 %) | 14 (35 KB, 1.9 %) | 2.6 % |
| full 4 (#1575) | 7 (12 KB, 0.7 %) | 14 (38 KB, 1.7 %) | 2.4 % |
| ultra 1 (#1580) | 7 (17 KB, 0.8 %) | 14 (38 KB, 1.7 %) | 2.5 % |
| ultra 2 (#1579) | 8 (17 KB, 0.9 %) | 15 (39 KB, 1.9 %) | 2.8 % |

Dispatches include follow-ups to a running helper (`SendMessage`). Reports count deliveries, so a background helper
counts twice: its launch notice and its report. Each background report includes 800 bytes for the text around it, an
estimate. Tokens are estimated at 4 bytes each; at 3 bytes the highest run is 3.7 %.

The `Agent <type>` rows of the main context mix alone are too low for this question: in the full and ultra runs most
helpers ran in the background, and those rows then hold only the launch notice of 1,050 bytes.

**No-go for the full part B of ticket 14.** Every run is under the ticket's limit of 5 %, so part B shrinks to the brief
file. The owner then chose fixed headings in the message instead of that file (22 December 2026). Hand-over by file can
save about this share of the main session's cache reads at most; the average context of the main session has to come
down elsewhere (part C and the other levers).

### Developer at low effort

Ticket 14, 22 December 2026. The developer step of the lite task of #1561 and the full task of #1573 and #1575 was replayed
from the base commit with one hand-over per task (R-WORK-14), on the same model. The hidden tests are the acceptance
tests of the merged PRs. Weighted counts input tokens: cache write 1.25, cache read 0.1, output 5.

| Run | Hidden tests | Edits outside `may change` | Tokens | Weighted | Calls |
|---|---|---|---|---|---|
| lite, medium | 23 of 23 | none | 1.21M | 297K | 16 |
| lite, low | 23 of 23 | none | 0.82M | 227K | 12 |
| lite, low, repeat | 23 of 23 | none | 0.95M | 237K | 13 |
| full, medium | 18 of 18 | none | 1.49M | 608K | 13 |
| full, low | 18 of 18 | none | 1.73M | 613K | 14 |
| full, low, repeat | 18 of 18 | one doc line that belongs to the change, reported | 1.42M | 421K | 12 |

The lite hand-over said that breaking tests had not been searched for everywhere, not that two existing tests would
break. All three developers found them, left them alone and asked: medium before building, low after. All three full
runs also left a red test from the spec commits alone and reported it. A blind review of the three full builds found
nothing blocking and put medium last, by a small margin.

**Low passes the trial.** Limits: one medium run per task, so part of the token difference can be chance; the project
hooks were off; integration and e2e tests did not run; risk work was not tried. The developer is a small part of a
task's total, so this does not replace the lever on the main session's context.

### Earlier compaction with a ledger

Ticket 14 part C, 23 December 2026. Per task one run as today and one that compacts near 150K tokens and keeps a ledger
by hand. All four started from `8e9c43e2` and ended green (draft PRs #1644, #1645, #1650 and #1652, closed without merge).

| | lite, as today | lite, early | full, as today | full, early |
|---|---|---|---|---|
| Tokens, as billed | 8.74M | 5.32M | 15.83M | 13.72M |
| Cost at list price | $5.68 | $4.75 | $9.93 | $14.40 |
| Main session only, summaries not counted | $3.34 | $3.26 | $5.68 | $7.55 |
| Main session: average context | 169K | 112K | 271K | 113K |
| Main session: calls | 37 | 35 | 42 | 62 |
| Main session: compactions | 0 | 1 | 0 | 5 |
| Files the main session read again after a compaction | – | 3 | – | 38 of 57 |
| Blocking review findings | 0 | 0 | 0 | 2, in the spec review |
| CI rounds until green | 2 | 2 | 2 | 2 |

**Rejected (the owner decides by landing this record): the hook is not built.** By the ticket's adopt rule lite passed:
fewer tokens, first-time-green and findings no worse. Full did not: fewer tokens, but two blocking review findings
against none. That is one pair of runs, so it can be chance. The stronger reason is one the rule does not name: fewer
tokens did not mean lower cost. In these runs a cache read cost a twentieth of new input on Opus, and a cache write by
the main session twice as much as new input. Each compaction writes the context to the cache again, here 52K to 118K
tokens. On full, the main session saved $0.94 on reads and paid $2.57 more on writes.

- **On lite** the main session cost about the same. The lower total came from the helpers, which did not compact there,
  so it is probably chance.
- **On full** three compactions fell in the first eight minutes, during the reading and the spec.
- **The setting also reaches the helpers**: on full the developer compacted twice and the reviewer once.
- **The token target counts a cache read as much as a cache write.** A lever can therefore pass the 60 % target and
  cost more.

Limits:

- One run per variant, one threshold, main session at medium effort.
- The project hooks were off, the permission mode was auto and the fixed load was 61K, so these totals do not compare
  with the starting values.
- The runner stopped the developer of the early full run after ten minutes and it was resumed. That raised the
  developer's cost; the main session row hardly changed.
- Two earlier lite runs do not count: the sandbox of the test setup blocked the commit in one, and the other was stopped
  for the same setup.
- "Read again" is counted from file paths in the commands, so it is an estimate.
- How a subscription's usage limit weighs cache reads is not known here.

Threshold: `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE=40` with `CLAUDE_CODE_AUTO_COMPACT_WINDOW=400000`; the runs as today had the
same window without the override. Costs are `total_cost_usd` of Claude Code, tokens the `modelUsage` of the same result.

### Landing and lessons before F1

Ticket 64, 23 December 2026. What three PRs cost from the green check to the end of their work, before stage F1 changes the
routes, the retro and the lesson step. No pass rule; amounts are rounded. All three built a spec in an ordinary cloud session, touched owner paths
and were landed by the owner. Read back from the session events; no new runs.

| | #1535 (ticket 06) | #1538 (ticket 22) | #1631 (ticket 16) |
|---|---|---|---|
| Landing: green until the merge | $0.47 (1.93M, 8 calls) | $0.62 (1.87M, 7 calls) | $2.06 (1.91M, 10 calls) |
| Wrap-up: cleanup, CI on `main`, final report | $0.28 (1.00M, 4 calls) | $0.42 (1.69M, 6 calls) | $0.95 (3.06M, 14 calls) |
| Lessons: search, write, file | $0.36 (1.27M, 5 calls) | $0.76 (3.13M, 11 calls) | $0.23 (0.64M, 3 calls) |
| Use outside the main-session calls | – | – | $0.18 (0.78M) |
| **Total** | **$1.11 (4.20M)** | **$1.80 (6.68M)** | **$3.42 (6.38M)** |
| Share of the whole session's cost | 10 % | 13 % | 10 % |
| Permission prompts | 1 | 3 | 3 |
| Questions in chat | 1 | 2 | 2 |
| Green until the merge | 4 min | 67 min | 5 h 58 min |
| Main model, context per call | Opus 5.5, 239K to 256K | Opus 5.5, 260K to 290K | Opus 5.6, 182K to 235K |
| Other work in the session afterwards, not in the total | $0.42 (1.56M) | $0.24 (0.88M) | $0.38 (1.21M) |

What the lesson step delivered. None of the three changed a rule, check or text itself:

| PR | Delivered |
|---|---|
| #1535 | two new issues (#1536, #1537) and a repeat noted on #1533 |
| #1538 | #1440 closed, #1106 and #1389 updated as partly solved, a repeat noted on #1210 |
| #1631 | one new issue (#1638) and a repeat noted on #1379 |

What stands out:

- **The size of the context sets the price, not the work.** Every call reads 180K to 290K tokens again, so even a wake-up that
  changes nothing costs about $0.06 per call, and it usually takes two.
- **Waiting costs a reload.** #1631 waited for the owner overnight. The cache had expired, so the first call after the wait
  wrote 194K tokens again: $1.55, almost half of its total.
- **The retro numbers are cheap.** `retro.mjs` runs before green, so it is outside the table: one response of about $0.05 on
  #1535, two of $0.05 and $0.07 on #1538 (without output). On #1631 it was not looked up.
- **Prompts.** Five of the seven came from following the PR or from the session's own check-in. ADR 0125 has since released all
  of those except reading a check-in (`get_trigger`). The other two were plan approvals, because #1538 ran in plan mode.

How to count it again (box of ticket 28):

1. **Source.** Page through the session with `list_events`, from the end back to before the green check, and save the pages.
2. **Start.** The first main-session call after the last required check of the final head completed (`completed_at` of the check
   runs). Leave out `check-core` when it ran again only because the draft was marked ready.
3. **End.** The last call about this PR or its lessons. New work the owner starts in the same session is reported on its own.
4. **Totals.** Each `result` event holds running totals (`total_cost_usd`, `modelUsage`); the difference between two of them is the
   exact cost and tokens of what lies between. Tokens are input, cache write, cache read and output together.
5. **Split.** Count each message id once and give it to one step by its main purpose. Input and cache come from the call's own
   `usage`; the output there is incomplete, so divide the output of the `result` over its calls by the length of their text and
   tool input. Prices are those of
   `scripts/kit/token-prices.mjs`. What `modelUsage` counts on top of the calls is the row "outside the main-session calls"; the
   events do not say what it was.
6. **Prompts and questions.** A prompt is a `control_request` of subtype `can_use_tool`. A question in chat is a turn that ends with
   one to the owner; repeating a question that is still open does not count again.

Limits:

- Three PRs, all with a lesson and all landed by the owner. A PR without a lesson, or one that the main session lands, is not in
  here.
- The totals of #1535 and #1631 are exact; that of #1538 starts halfway a turn, so its output before and after green is
  divided by step 5 (at most a few cents). The split between the steps is an estimate.
- About $0.50 of the wrap-up of #1631 went to finding out why `main` was red, which another PR had caused.
- After F1, compare dollars at the same model prices, and name the context size next to them: a session with a smaller context
  lands cheaper whatever the route does.
