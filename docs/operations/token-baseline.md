# Token baseline

What one lite, full and ultra task cost in December 2026, how to repeat such a run, and what the measurements decided. For whoever wants to compare a later
change or a new model with that benchmark.

There are no measurement rounds and no token target (owner decision, 23 December 2026, plan D52). Nobody has to start a run; real PRs are counted with the same commands.
The separate runs, trials and pass rules stood here until commit `fcf6678ae`: `git show fcf6678ae:docs/operations/token-baseline.md`. An older document that names
a line, a section, a number, a run or a defect you do not find here means that commit.

## The benchmark

| | lite | full | ultra |
|---|---|---|---|
| Starting runs, green commit | #1556 `3fde5cdc`, #1561 `2de6f61e` | #1573 `1e457931`, #1575 `60eba52f` | #1580 `835f2f4e`, #1579 `651df002` |
| Date | 20 December 2026 | 21 December 2026 | 21 December 2026 |
| Tokens, mean of the two | 8,356,391 | 45,056,080 | 50,140,279 |
| Cost at list price, per run | about $3.95 and $4.30 | about $15.87 and $14.51 | about $18.69 and $18.41 |
| Calls of the main session | 45 and 47 | 147 and 124 | 148 and 132 |
| Average context of the main session | 141K and 146K | 253K and 247K | 248K and 247K |
| CI rounds until green | 1 and 1 | 3 and 2 | 2 and 3 |
| Blocking findings in the spec review | no spec review | 1 and not recorded | 0 and 2 |

- **Models:** main session and reviewer Opus 5.5, developer and tester Sonnet 5.5. Only ultra has a tester.
- **Code review:** no blocking finding on the code is recorded. On #1561 and #1575 the reviewer kept the raise of `.kit/budget.json` open as blocking until the owner decided.
- **CI rounds:** a round per pushed commit that ran CI. One of the three on #1573 and one of the three on #1579 was cancelled by a newer push.
- **Cost:** an estimate from the token tables at the list prices of 23 December 2026 (`scripts/kit/token-prices.mjs`): cache writes of the main session at the 1-hour
  price, those of a helper at the 5-minute price.
- **Side-by-side review:** not done between the starting runs.
- **One later lite run**, 23 December 2026, before stage F1 changed the routes (#1668 at `2f1ca880`, developer Sonnet 5.6 at low effort): 8.83M tokens, $4.52, 56 calls of the
  main session, average context 127K, one CI round, one blocking finding, no permission prompt. One run, so no proof of a gain or a loss.

## Repeating a run

Three fixed tasks, one per route. Each is built through the route the rulebook has at the time of the run, in a fresh cloud session on a fresh branch from `main`, with
the brief word for word as the first message. The PR stays a draft and is closed afterwards, so the task stays open on `main`. A run that continues an earlier session does not count,
and one that does not end green is reported, not counted. Note the model of every role and the permission mode.

**Starting a run.** The lead session starts each run with `create_session` and checks it before it counts:

1. Pass `source_url` (the template repository on GitHub) and `permission_mode` `default`. Without `source_url` the
   session starts in `/home/user` with no checkout: no toolchain, no hooks, no agents from `.claude/agents/`, and the
   transcripts land under `~/.claude/projects/-home-user`, so the brief's token command measures nothing (#1569).
2. Before it waits, read the new session back with `get_session`: `session_context.sources` names the repository.
3. A few minutes in, read the run's first events: the SessionStart hook output names the branch and shows no
   `toolchain missing` or `safeguards inactive`. If it does, stop the run, close its PR and start a new one; the
   broken run is reported, not counted.

The briefs still name the routes from before F1. Read them with these notes:

- lite: "the light route" is the lite route, and the main session builds and writes the failing test, not the `developer`.
- full: the plan is the brief of the skill `spec` in the PR, with no architect, spec or ADR. A criterion of `bestandsopslag` that becomes untrue still changes along (R-WORK-07).
- ultra: "the full route" and "risk work" are the ultra route. That the main session writes the spec differs from ADR 0128.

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
> `pnpm metrics:tokens ~/.claude/projects/-home-user-template --json` and put the output in the PR description.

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
> `pnpm metrics:tokens ~/.claude/projects/-home-user-template --json` and put the output in the PR description.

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
> draft PR is green, then run `pnpm metrics:tokens ~/.claude/projects/-home-user-template --json` and put the output in the
> PR description.

## Side-by-side review

A cheaper run is only better when its result is at least as good (plan D51). This method was never tried; nobody has to run it.

**Pairs:** the green commits of the starting runs. Their PRs never landed, so only these commits hold the code. A first new run goes with the first, a second with the second.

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
the likely cause and the owner decides what is repaired or goes back.

## What can be measured where

- **Measure before the cloud session ends.** Claude Code stores main and subagent transcripts under
  `~/.claude/projects/<session start directory with non-alphanumerics replaced by "-">/` until container reclamation.
  Run `pnpm metrics:tokens` last for tokens per role and model. From a worktree, pass the original transcript directory
  explicitly (usually `~/.claude/projects/-home-user-template`). A missing directory exits 1 and lists available projects
  (`scripts/kit/metrics-tokens.mjs:543`). Apart from the totals it reports per run the GitHub calls and the git forms
  (`scripts/kit/github-calls.mjs:1`); copy the listed git forms into the run's record. Check the start path before retrying. Late checkouts invalidate the run.
- **Permission prompts and CI rounds come from the metrics store.** `pnpm metrics --branch <branch>` counts permission
  prompts (`permission prompts`) from the session's hook events and CI rounds (`CI rounds`, one per head SHA) from
  `gh api` (REST) over the session's time window (`unknown` without `gh`). The store lives in the container, so run it
  at the end of the session like `metrics:tokens`. The briefs above name only `metrics:tokens`, so whoever
  starts the run also runs `pnpm metrics --branch <branch>` after it.
- **The fixed load** (system prompt, tools, MCP and skill listings, always-loaded files) shows as the context of the first
  call (`Min ctx` in `pnpm metrics:tokens`). `/context` counts it another way, so compare like with like.
- **A session cannot see its own permission prompts.** Whoever started the run counts them from its events (defect 8).

## How it is measured

`pnpm metrics:tokens` instead of the plugin `session-report`: it reads the same transcripts per role, needs no new dependency and runs in the cloud session.

| Measure | Source |
|---|---|
| Tokens per role and model: input plus cache creation, cache read, output, calls | `pnpm metrics:tokens --json` at the end of the run (`perModel` per role) |
| Cost at list price per role and model: input, cache write, cache read, output | `pnpm metrics:tokens --json` (`cost` per `perModel` row and in total); an estimate from the transcripts with the dated prices of `scripts/kit/token-prices.mjs`, without calls that Claude Code does not write there and without web search charges |
| Tokens per accepted task | The sum over all roles, for a run that ends green; a run that does not end green is reported, not counted |
| What fills the main context | The "Main context mix" of `pnpm metrics:tokens`: tool-result bytes per source, weighted by how often each is re-read (context-mix spec) |
| What the hand-over to subagents costs | The "Main hand-over" line of `pnpm metrics:tokens` (`mainHandover` in `--json`): dispatches and reports, an estimated share of the main session's cache reads |
| Rounds | CI rounds from `pnpm metrics --branch <branch>` (`CI rounds`, one per head SHA since 2026-12-21); review rounds from `pnpm metrics --pr-table --branch <branch>` |
| Permission prompts | `pnpm metrics --branch <branch>` (`permission prompts`, from the hook events), run at the end of the session |
| Owner questions | Questions the session asks; the brief allows none, so each one is a defect in the brief or the route |
| First-time-right | Green on the first CI run, yes or no |

Transcripts on a laptop: `pnpm metrics:tokens ~/.claude/projects/<directory> --json`. Each start directory, so also each worktree, has its own; Claude Code deletes them after 30 days
(`cleanupPeriodDays`).

## What the measurements decided

### Where the tokens go

The main session uses 65 to 84 % of a task, almost all of it re-reading its own context. Run 3 of the ultra brief (18 December 2026, #1494, 46.3M tokens) already showed it: 73.3 % at an
average context of 251K. So the main session hands work to helpers, puts independent calls in one response, and offers a fresh session after a piece (skill `handoff`).

### Fixed load

From 99.2K to 79.4K tokens by `/context` on 22 December 2026, by switching off plugins and denying tools that the cloud host adds (#1625, #1626, `docs/ENVIRONMENT.md`). The aim is
at most 80K. The skill listing keeps its default share: halving it could hide our own skills. Three more plugins went off on 24 December 2026 (ticket 90). A fixed `tools` list for the helpers took the
start of the tester from 38.0K to 20.7K and of the developer from 38.5K to 32.2K.

### B4 spike

Three of the five test defects of run 3 were already red on the commit with only the tests, `9cc63802`: a cascade counted without an actor, a foreign cursor from a refused `limit`, and a
helper that missed nullable fields. The other two a job on changed and new tests misses: the menu list was red too, but in an unchanged file, and the two identical toasts
needed the build. So CI got a job that runs new tests early and sets the expected 501s
apart (spec `early-tests`).

### Where the lite calls go

Of the 45 and 47 calls of the lite runs, 23 and 22 could go without dropping a check, mostly reads, edits and measurements done one by one and repairs of causes that are gone now. That became
"Economical with context" in `CLAUDE.md` (ticket 46).

### Hand-over between the main session and its subagents

Dispatches and reports are 2.1 to 2.8 % of what the main session re-reads. Too little for a hand-over by file; the owner chose fixed headings in the message (22 December 2026, R-WORK-14).

### Developer at low effort

In a replay of one lite and one full task, low effort passed the same hidden tests as medium, and stayed within the task, so the developer runs at low effort. One medium run per task, so the saving can be chance. Not tried: risk work and tests
that need a database.

### Earlier compaction with a ledger

Rejected (#1656). Compacting near 150K tokens used fewer tokens but made the full task dearer, $14.40 against $9.93, with two blocking review findings against none: each compaction writes
the context to the cache again, and a write costs far more than a read. Judge by dollars, not by tokens alone. One run per variant, so the findings can be chance; the price of
the cache writes is not.

### lite between the levers and F1

No gain shown (the run of 23 December above). Each call was lighter, but there were more of them, and the developer paid $0.31 to write its context again after two long waits for tests: the cache of a
helper lasts 5 minutes.

### Landing and lessons before F1

Three PRs cost $1.11, $1.80 and $3.42 from green to the end of their work, 10 to 13 % of the session (#1535, #1538, #1631). The size of the context sets that price, and waiting overnight
costs a reload ($1.55 on #1631). Ticket 28 holds the count after F1.

### Pass rules

Lapsed with D52. One still explains a rule elsewhere: a run in auto mode earned no credit for the target of 0 permission prompts (ADR 0121).

### Defects other documents name

| Defect | What it was | Now |
|---|---|---|
| 8 | A session cannot report its own permission prompts | a limit; see "What can be measured where" |
| 12 | CI rounds counted every workflow run | one round per head SHA (owner decision, 21 December 2026) |
| 13 | A cloud run was asked for `subscribe_pr_activity` and `unsubscribe_pr_activity` | released by ADR 0125; ticket 38 holds the last proof |
