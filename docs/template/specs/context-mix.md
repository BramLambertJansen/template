---
status: approved
namespace: context-mix
---

# Main context mix in meting:tokens

Plan stage B3 (`docs/plans/backlog/framework-refactor.md`), owner decision 2026-12-18: only this measurement; the
consultant keeps fixing CI itself (plan B3). Baseline run 3 measured the main session's average context at 251K against a
target of at most 130K (plan §5), but not what fills it, and cloud transcripts are gone after a run. A one-off measurement
of 16 local main-session transcripts (2026-12-18) found test and log output small and the rest spread over many small
reads; run 4 needs that view as a standard part of `pnpm metrics:tokens`.

## Goal

`pnpm metrics:tokens` reports which tool results fill the main session's context, weighted by how often each is re-read,
and what the hand-over to and from subagents costs as a share of the main session's cache reads.

## Roles and who sees what

Whoever runs `pnpm metrics:tokens` (read-only, local transcripts, no network). Built by the `developer` (template
maintenance mode, `scripts/**` is `voorReview`; named in the PR); the owner merges.

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no API route, permission or error code.

## Integration

n/a — no external service; the script reads local files only.

## Copy the shape of

n/a — no app code, so no path from `docs/golden-path.md` applies; the change extends `scripts/kit/metrics-tokens.mjs` in its
own style (`countLines`, `collect`, `report`, `render`, `--json`).

## Reuse and UX

- Components: n/a — command line.
- Scope: only main-session transcripts (`<dir>/<session>.jsonl`), not subagent files, and in them only lines with
  `isSidechain` not true.
- Where: `countLines(role, lines, seen)` also fills a mix on the role, with the run-wide `seen` set that `collect` already
  passes; `report` reads only the `main` role's mix, as it does for `mainTopTools`. A `tool_result` in history that a
  resumed session copies into a new file is counted once per `tool_use_id` over the run (a second sighting adds nothing).
- Calls: one call per assistant message id with usage, the first line of that id, model `<synthetic>` skipped, exactly as
  `countLines` counts them.
- Results: every `tool_result` block in a `user` line. Size: UTF-8 bytes (`Buffer.byteLength`) of its text, a string or
  the sum of its `text` parts; other parts (images) count 0. Weight: size × the number of calls after it in the same
  file, up to the next line with `type` `system` and `subtype` `compact_boundary`; a result after the last call weighs 0.
- Source key, from the `tool_use` with the same id (seen anywhere earlier in the file):
  - `Bash`: the first word of `command` after leading words matching `^[A-Za-z_][A-Za-z0-9_]*=`; for `pnpm`, `node`, `git` and `gh` the first two
    words: `Bash <words>`; empty command: `Bash`.
  - `Read`: `Read <first two segments>` of `file_path` relative to the `cwd` of the line that holds the `tool_use`; one segment: that segment; outside
    `cwd` or no `cwd`: the file name; no `file_path`: `Read`.
  - `Agent` or `Task`: `Agent <subagent_type>`, without it `Agent`. `Skill`: `Skill <skill>`, without it `Skill`.
  - Any other tool: its name. No matching `tool_use`: `unknown`.
- Fixed load (system prompt, listings, attachments) is not in the mix; `Min ctx` already shows it.
- Text output, after the tool-call line: a blank line, then `Main context mix (share of re-read bytes):` and at most 10
  rows `<share>% <key> (<n> results, <KB> KB)`; with no tool results: `Main context mix: none`. Share:
  `percent(weight, total weight)` (so `12%`, `12.5%`); KB: `bytes / 1000` rounded to a whole number. Order: weight
  descending, then key in code-unit order (`<`, not `localeCompare`). With all weights
  0 the rows show `0%`.
- JSON: `mainContextMix`, every key as `{ key, results, bytes, weight, share }` in the same order.
- Hand-over (ticket 14 part A): apart from the mix, which stays as it is so that earlier runs stay comparable. The mix
  misses the report of a helper that runs in the background: its `tool_result` is only a launch notice (1,050 bytes in
  the starting runs) and the report comes later as another line. Same scope, call count, `compact_boundary` rule and
  run-wide `seen` set as the mix.
  - Dispatch: every `tool_use` block named `Agent`, `Task` or `SendMessage` (a follow-up to a running helper), once per
    block id. Size: UTF-8 bytes of `JSON.stringify(input)`. Weight: size × the calls after the call that holds the block.
  - Report, each once per `tool_use_id` or, for the last two forms, per line `uuid`: the `tool_result` of a dispatch
    (launch notices included, they are re-read too); a `user` line whose `origin.handback` is true; a task notification (a `user`
    line with `origin.kind` `task-notification` or an `attachment` line with `attachment.type` `queued_command` and
    `attachment.commandMode` `task-notification`) whose `<tool-use-id>` is a dispatch in the same
    file, also when that block was already counted in another file. A line without a `uuid` always counts; that a resumed
    session keeps the `uuid` of copied lines is an assumption. Size: UTF-8 bytes of
    the text (`message.content` or `attachment.prompt`). Weight as in the mix.
  - Share: `percent(weight / 4, cache read of the main role)`, with 4 bytes per token as a fixed estimate; 0 without
    cache reads. It runs slightly high (the first call after an item writes it to the cache, yet counts) and slightly low
    for notifications (the wrapper text around them is not in the transcript line).
  - Text output, after the mix: a blank line, then `Main hand-over: dispatches <n> (<KB> KB, <share>%), reports <n>
    (<KB> KB, <share>%), together <share>% of main cache reads (estimate, 4 bytes per token)` on one line; without dispatches and reports:
    `Main hand-over: none`. KB as in the mix.
  - JSON: `mainHandover` after `mainContextMix`: `{ dispatches, reports, share }`; `dispatches` and `reports` are each
    `{ count, bytes, weight, share }`. The total share is computed from the summed weight, not from the rounded shares.
- Focus order and keyboard: n/a — no UI.

## Acceptance criteria

Entry points: AC-1, AC-2 and AC-4 through the exported per-file function and `report`, AC-3 through `collect` on a
temporary directory, AC-5 to AC-7 through `collect`, `report` and `render`.

- **context-mix/AC-1** — Given a main transcript with `tool_use` blocks for `Bash` (`pnpm pr:verify 7`, `git grep -n x`,
  `FOO=1 sed -n 1p f`), `Read` (one path under `cwd` with three segments, one outside `cwd`), `Agent` with and without
  `subagent_type`, and their `tool_result` blocks (one with a non-ASCII character, one with an image part), when the mix
  is reported, then it holds one row per key as in Reuse and UX (`Bash pnpm pr:verify`, `Bash git grep`, `Bash sed`,
  `Read docs/operations`, `Read <file name>`, `Agent reviewer`, `Agent`) with the right `results`, `bytes` and `weight`,
  in the order of Reuse and UX, and the shares add up to 100 within rounding. Test: `test/rails/metrics-tokens-mix.test.ts`
- **context-mix/AC-2** — Given an assistant message id repeated over three lines, a `<synthetic>` message and an assistant
  line with `isSidechain` true after a result, then each counts as Reuse and UX says (one call, none, none) in that
  result's weight; given a result before a `compact_boundary` line, then its weight counts only the calls before that
  line; given a result without a matching `tool_use`, then its key is `unknown`. Test: `test/rails/metrics-tokens-mix.test.ts`
- **context-mix/AC-3** — Given a directory with a main transcript and a subagent transcript that both hold tool results,
  then `collect` and `report` put only the main transcript's results in `mainContextMix`; given transcripts without tool
  results, then the text output holds `Main context mix: none` and the JSON an empty array. Test:
  `test/rails/metrics-tokens-mix.test.ts`
- **context-mix/AC-4** — Given main tool results with 12 keys, two of them with equal weight, then the text output lists
  exactly 10 rows in the row form and order of Reuse and UX, and the JSON lists all 12; given results that all weigh 0,
  then the rows show `0%`. Test: `test/rails/metrics-tokens-mix.test.ts`
- **context-mix/AC-5** — Given a main transcript with an `Agent`, a `Task` and a `SendMessage` block (one with a
  non-ASCII prompt, one in the second line of a repeated message id) and calls after them, when it is reported, then
  `mainHandover.dispatches` holds the count, bytes and weight of Reuse and UX, the call that holds the block does not
  count in its own weight, a `compact_boundary` ends the weight, a block after the last call weighs 0, and a block id seen in a second file counts once.
  Test: `test/rails/metrics-tokens-handover.test.ts`
- **context-mix/AC-6** — Given a main transcript with the `tool_result` of an `Agent` block, a hand-back line, a task
  notification of that block as a `user` line and one as an `attachment` line, and task notifications of a `Bash` block,
  of an unknown id, without an id and in an `attachment` of type `critical_system_reminder`, then `mainHandover.reports`
  counts only the first four with their bytes and weight; a `uuid` seen in a second file counts once, and a new
  notification in a second file that repeats the dispatch block counts, as does every line without a `uuid`; `mainContextMix` is the same as without the hand-back and notification lines.
  Test: `test/rails/metrics-tokens-handover.test.ts`
- **context-mix/AC-7** — Given a main transcript with known hand-over weights and cache reads, and a subagent transcript
  with its own `Agent` block, then the shares and the text line are those of Reuse and UX and the subagent's block is not
  counted; given a transcript without hand-over, then the text holds `Main hand-over: none` and the JSON has zeros; given
  no cache reads, then the shares are 0. Test: `test/rails/metrics-tokens-handover.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| A `tool_result` without a matching `tool_use` | key `unknown` | n/a |
| A result after the last call | weight 0, still counted in `results` and `bytes` | n/a |
| An `is_error` result | counted like any other result | n/a |
| Broken JSON line | skipped, as today | n/a |
| A task notification without a `<tool-use-id>` or of an unknown id | not counted as a report | n/a |
| A dispatch or report after the last call | weight 0, still counted in `count` and `bytes` | n/a |

## Also affects

- `scripts/kit/metrics-tokens.mjs` (header comment, per-file counting, `collect`, `report`, `render`),
  `test/rails/metrics-tokens-mix.test.ts` (new file: the developer does not edit an existing test file).
- `docs/operations/token-baseline.md`, "How it is measured": a row for the context mix.
- `docs/operations/measurements.md`: the list of what `pnpm metrics:tokens` shows names the context mix.
- `docs/plans/backlog/framework-refactor.md`: no change; the owner's B3 text, the developer comparison and the §5
  targets landed on `main` separately and are the plan context of this measurement.
- The existing test "JSON output has the documented shape" (`test/rails/metrics-tokens.test.ts:111`) gains
  `mainContextMix`, and with AC-5 to AC-7 `mainHandover`; the reason goes in the PR (R-TEST-02).
- AC-5 to AC-7: the same script and docs, `test/rails/metrics-tokens-handover.test.ts` (new file), the result of the starting
  runs and the go or no-go for part B in `docs/operations/token-baseline.md`, a changelog fragment, part A in the ticket
  file, and `.kit/budget.json` (the factory grows; the owner lands it). The starting runs left no transcript files: their
  numbers come once from the session events, with the definitions above, cut at the recorded call count of each run.

## Out of scope

- Fixed load (plan B2); script output (plan P15, B6); the developer comparison (plan stage E).
- Tokens instead of bytes: the mix is a relative measure of transcript text; only the hand-over share estimates tokens.
- Parts B to D of ticket 14 (hand-over by file, the ledger).
- Changing skills or agents.
- github-route/AC-19 (GitHub calls and their result bytes): built later in the same script; it reuses this
  `tool_use`/`tool_result` pairing, and its lines follow the hand-over line.

## Test plan

1. The `developer` writes the tests of AC-1 to AC-7 first with small transcripts, red before the build, then builds.
2. Once by hand: `pnpm metrics:tokens` on the local transcript directory, the mix (and the hand-over line) in the PR.

## Open questions

- **OV-1 ✅ decided** — Only the context mix; the CI handover is dropped (owner, 2026-12-18).
