# Measuring

What the measurements of a session, a PR and the host mean. The steps of the work itself: [agent workflow](agent-doorloop.md);
the commands for the retro and the checks on the PR text are there under "Metingen lezen" and "Finishing the PR and statuses".

## Local load

The memory limit is in `scripts/kit/geheugen.mjs`: low memory is less than 6 GiB available; on macOS, where
libuv counts only free pages, a host with at most 8 GiB RAM. A CPU load (loadavg over 1 minute) of at least
the number of cores also counts as limited, and with tight memory and such a load Vitest runs with one worker (lesson #1000). The
measurement happens once at the start and lags behind: load that arises only afterwards does not change the plan, so a
timeout under load stays possible. `GATE_WEINIG_GEHEUGEN=1` or `0` (or `GATE_LOW_MEMORY`; both set is an error) decides for the host, except that the one-worker rule is only turned off by `0`: `1` alone does not make it true. `pnpm gate:fast` reports it below the limit: lint and tests then wait for each other,
while the other fast gates keep their existing lane, and Vitest runs with at most two workers instead of four
(`vitestWorkers`, lesson #866). All checks run exactly once, also after red.
Trigger: on the shared 8-GiB host an ESLint process of 1.8 GiB ran next to the tests; the swap was full and the gate
took 486 s with timeouts. This is a local observation, not a fixed run time. The CLI regressions in
`test/rails/gate-fast-memory.test.ts` guard both plans and the keeping of all gates and exit codes.

`pnpm lint` gives ESLint a heap of 4096 MB (`package.json:29`): on 19 November 2026 it peaked at 2379 MB and broke
off at the default limit of 2144 MB. On a host with 8 GiB, ESLint can therefore grow larger than before; the plan for
low memory stays necessary. The ESLint calls on single files do not have that heap: the pre-commit hook
(`lefthook.yml:11`) and the PostToolUse, Stop and tester hook (`postEdit`, `stop` and `subagentStop` in `rails/hooks/lib/werkstraat.mjs`). Their
memory use with many files has not been measured.

The same memory limit bounds Playwright: one worker below the limit, otherwise half of the CPUs (at least one,
at most four). On CI the number of workers therefore never rises, but it can drop: a runner with 4 vCPU goes from four
to two workers. That is intended (each worker runs its own Chromium next to API and Vite). All e2e tests, CSP, axe and timeouts are kept. Trigger: the local run with eight workers on the shared
8-GiB host ended after 10.3 minutes with 67 timeouts/errors and seven passing tests; the ordinary pre-commit check took
422 s at the same time. The new plan has been tested on the real configuration; running in the runner needs CI evidence, because
`playwright.config.ts` is host code (ADR 0044). A new plan does not turn the old red run green.

With `node scripts/kit/feiten.mjs`, ask only for the sections the task needs. `where <word>` searches the code map
instead (`scripts/kit/code-map.mjs`, spec `code-map`). The UI catalogue and TypeScript compiler
are only loaded with `componenten` or with a call without sections; text and JSON output stay the same. The sections are
in `scripts/kit/feiten-secties.mjs`; `specs`, `adr` and `fase` are pure functions over a reader, so that `pnpm leespad` can also
measure them on the base.

Local comparison on 25 October 2026 (Node 26.11.1, five separate processes per version, `gates --json`): median 426 ms
before and 32 ms after deferred loading. This is a snapshot. `test/scripts/feiten-lazy.test.ts` guards the avoided import;
the existing facts and toolchain tests guard the output and error handling.

The Stop feedback (also SubagentStop of the developer) looks at the worktree plus what the branch has committed since
`origin/main` (`changedFiles` in `rails/hooks/lib/werkstraat.mjs`); a clean worktree with red committed code therefore still gives feedback.
Each red check gets its own share of the 40 lines (`feedback` in `rails/hooks/lib/werkstraat.mjs`). While a developer or
tester runs in the background, the Stop of the main session checks nothing; the check comes at the first Stop without one
(spec `stop-waits-for-builder`).

## SessionStart context

The hook gives only what a session needs right away: branch, lag behind main, PR status, changed files, a
failed e2e result and the stack notice (`stack down: <diensten>` when only "niet bereikbaar" errors occur; other
doctor errors appear in full). The spec list, a passed or missing e2e result and the ✓ lines of the doctor are no longer
in it: ask for `node scripts/kit/feiten.mjs gates specs fase` and `scripts/doctor.sh` yourself (sessionstart-slank AC-1 to AC-5).

## What the numbers mean

`prompts` counts received `PermissionRequest` events (permission requests; that is what the text output calls them), not tasks or
messages from the owner.
`UserPromptSubmit` counts for `eigenaarberichten`, where the first message of the session is the task and does not count.
`promptsPerModus` only distributes those permission requests over their supplied `permission_mode`; if that is missing, the
mode is `onbekend`. Zero prompts and an empty mode distribution prove no permission mode, nor that there were no
owner messages. A classifier decision in auto mode is no evidence of a click by the owner.

Key figures per PR: `pnpm meting --pr-tabel --branch <naam>` gives a markdown table for the PR description (lead time,
review rounds, CI red, refusals as an upper bound, refusals and subagents per role); `pnpm leespad [--ref <ref>]
[--basis <ref>]` counts the bytes of the mandatory reading path per scenario (meting-kerncijfers/AC-1 to AC-4), of
`docs/framework.md` only the text before the first heading plus §8 with 8a, 8b (`node scripts/kit/feiten.mjs hoofdstuk 8`), with
target and warning threshold per scenario, the "let op" notices from 85 % of the limit of `AGENTS.md` and `CLAUDE.md`,
and the measurements of chapters, rulebook, specs, ADRs, rules, skills and operations docs against their target value (ADR 0065;
never red). `pnpm meting --trend` compares CI red and review rounds over the last ten merged PRs with
the ten before them (`scripts/kit/meting-trend.mjs`; leesbudget/AC-7). A red run counts for the PR in whose period, from
opening to merge, it started: branch names are used again.

`pnpm meting:tokens [<directory>] [--json]` shows tokens per role (sessions, calls, input plus cache creation, cache read,
output, share, minimum, average and maximum context per call, models), per role one row per model (calls, input plus
cache creation, cache read, output; `Tokens per model:` and `perModel` in `--json`), the cost at list price of each such row split in
input, cache write, cache read and output (`cost` in `--json`; prices with their source and date in
`scripts/kit/token-prices.mjs`, a model without a price shows `?`), the total with the cache-read share of input and
the top tool calls of the main session and the main context mix (which tool results fill the context, weighted by how often
they are re-read; `scripts/kit/meting-tokens.mjs`) and the hand-over: dispatches to subagents and their reports as an
estimated share of the main session's cache reads (spec `context-mix`). It reads only the local Claude Code transcripts
in `~/.claude/projects/<repo root>` (no hook, no network); the role of a subagent comes from its `meta.json`.
The default directory follows the worktree root; for sessions started elsewhere pass the directory.

When a measurement says "let op" (ADR 0070, spec `meting-stuurt`):

- **Against the base.** `pnpm leespad` also measures the base, by default `git merge-base origin/main HEAD`
  (`scripts/kit/leespad.mjs:basisVan`), with the current code on the files of the base (`git show`). A scenario gets
  "let op" at 1 KB growth or more, a unit (spec, ADR, chapter, rule, skill) when it newly comes above its target value
  or grows 1 KB (5 lines) above it (`eenheidMeldingen`). Otherwise it says "equal to the base" or "was M".
- **Real step in the trend.** "let op: <maat> rose" only at 0.5 or more and 25 % higher (`meting-trend.mjs:echteStap`).
- **Derived facts calls.** Per scenario, the output of the `feiten.mjs` calls that the scenario files
  prescribe counts: injections and the step "Start with the facts" (`scripts/kit/leespad-feiten.mjs`); for `nieuwe-feature` also the
  path rules `api.md`, `web.md` and `database.md` (`PADREGELS`). A new call in an agent file therefore counts by itself.
- **Ceilings in `feiten.mjs`.** `specs` shows open specs, `adr` the proposed and the ten newest accepted, `fase` everything
  under "Now" and five under "Next", each with a count line (`scripts/kit/feiten-tekst.mjs`); `--alle` shows everything.
- **On the PR.** `ratchet` and `leespad` write to the summary of the CI job (`scripts/kit/samenvatting.mjs`); the
  skill `deliver` puts the "let op" lines in the PR description.
- **Recalibrate.** If a PR closes a phase, `check:roadmap` demands under `### Fase <n>` in `docs/roadmap-archief.md` a line
  `Herijking fase <n>: <datum>, leespad <n> KB, trend <uitslag>` (`scripts/kit/roadmap-herijking.mjs`, R-DOC-08).

`weigeringen` is an upper bound: a received `PermissionDenied` counts, as does a `PreToolUse` with an ID for which no
`PostToolUse` or `PostToolUseFailure` with the same ID has been registered yet. Both for the same ID count together
once. A running, aborted or not fully registered call can therefore count as a refusal. During a
measuring task, for example, the still running `pnpm meting` can count; after the registered completion the counter drops.
A `PreToolUse` of the tool `Agent` or `Task` without `PostToolUse` (a subagent that is still running) does not count; a refused
subagent call therefore counts only via a `PermissionDenied`, so for subagents this is no upper bound.
So compare the same session and branch at the same completed measuring moment and keep the snapshot with its time;
comparisons during and after a call are not equal observations.

Per role (spec `agents-leveren`, PR-1): `weigeringenPerRol` distributes the same refusals over the role (`a`) of the
refused event; an old metrics record without `a` counts as `onbekend`. `subagentsPerRol` counts per subagent type the completed
runs (`PostToolUse` or `PostToolUseFailure` of `Agent` or `Task`) and their tool calls: the sum of `tc`, which the metrics hook
takes only from `totalToolUseCount` of the `tool_response` (`rails/hooks/lib/meting.mjs:112`). A run without `tc` (in
the background, an error) counts as `zonderTelling`, not as zero (`scripts/kit/meting.mjs:198`). Both appear in the
text output (only when there is something to count), in `--json` per session and per branch and as rows in `--pr-tabel`
(`scripts/kit/meting.mjs:461`). Tokens per role are still missing: `totalTokens` counts only the last request of a
subagent and is not stored; that measurement follows in its own decision PR (OV-2).

Only received and stored events count. A `Read`, `Edit` or `Write` that a deny rule refuses (such as `Read(.env.*)`) produces
no hook event at all in Claude Code (checked with 2.1.312 for Read, Edit and Write) and so never counts; a Bash deny such as `docker ps` does.
So you prove the deny rule for `.env.*` with the notice in the session (`docs/nieuwe-app.md`, Phase 9.2), not with this count. The hook is fail-open:
missing registrations prove no zero. The count and regression trials are in `scripts/kit/meting.mjs` and
`test/rails/meting-eventketen.test.ts`. `--json` uses the same count definitions as the text output.
