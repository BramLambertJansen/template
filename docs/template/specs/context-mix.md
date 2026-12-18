---
status: approved
namespace: context-mix
---

# Main context mix in meting:tokens

Plan stage B3 (`docs/plans/backlog/framework-refactor.md`), owner decision 2026-12-18: only this measurement; the
consultant keeps fixing CI itself (plan B3). Baseline run 3 measured the main session's average context at 251K against a
target of at most 130K (plan §5), but not what fills it, and cloud transcripts are gone after a run. A one-off measurement
of 16 local main-session transcripts (2026-12-18) found test and log output small and the rest spread over many small
reads; run 4 needs that view as a standard part of `pnpm meting:tokens`.

## Goal

`pnpm meting:tokens` reports which tool results fill the main session's context, weighted by how often each is re-read.

## Roles and who sees what

Whoever runs `pnpm meting:tokens` (read-only, local transcripts, no network). Built by the `developer` (template
maintenance mode, `scripts/**` is `voorReview`; named in the PR); the owner merges.

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no API route, permission or error code.

## Integration

n/a — no external service; the script reads local files only.

## Copy the shape of

n/a — no app code, so no path from `docs/gouden-pad.md` applies; the change extends `scripts/kit/meting-tokens.mjs` in its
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
- Focus order and keyboard: n/a — no UI.

## Acceptance criteria

Entry points: AC-1, AC-2 and AC-4 through the exported per-file function and `report`, AC-3 through `collect` on a
temporary directory.

- **context-mix/AC-1** — Given a main transcript with `tool_use` blocks for `Bash` (`pnpm pr:verify 7`, `git grep -n x`,
  `FOO=1 sed -n 1p f`), `Read` (one path under `cwd` with three segments, one outside `cwd`), `Agent` with and without
  `subagent_type`, and their `tool_result` blocks (one with a non-ASCII character, one with an image part), when the mix
  is reported, then it holds one row per key as in Reuse and UX (`Bash pnpm pr:verify`, `Bash git grep`, `Bash sed`,
  `Read docs/operations`, `Read <file name>`, `Agent reviewer`, `Agent`) with the right `results`, `bytes` and `weight`,
  in the order of Reuse and UX, and the shares add up to 100 within rounding. Test: `test/rails/meting-tokens-mix.test.ts`
- **context-mix/AC-2** — Given an assistant message id repeated over three lines, a `<synthetic>` message and an assistant
  line with `isSidechain` true after a result, then each counts as Reuse and UX says (one call, none, none) in that
  result's weight; given a result before a `compact_boundary` line, then its weight counts only the calls before that
  line; given a result without a matching `tool_use`, then its key is `unknown`. Test: `test/rails/meting-tokens-mix.test.ts`
- **context-mix/AC-3** — Given a directory with a main transcript and a subagent transcript that both hold tool results,
  then `collect` and `report` put only the main transcript's results in `mainContextMix`; given transcripts without tool
  results, then the text output holds `Main context mix: none` and the JSON an empty array. Test:
  `test/rails/meting-tokens-mix.test.ts`
- **context-mix/AC-4** — Given main tool results with 12 keys, two of them with equal weight, then the text output lists
  exactly 10 rows in the row form and order of Reuse and UX, and the JSON lists all 12; given results that all weigh 0,
  then the rows show `0%`. Test: `test/rails/meting-tokens-mix.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| A `tool_result` without a matching `tool_use` | key `unknown` | n/a |
| A result after the last call | weight 0, still counted in `results` and `bytes` | n/a |
| An `is_error` result | counted like any other result | n/a |
| Broken JSON line | skipped, as today | n/a |

## Also affects

- `scripts/kit/meting-tokens.mjs` (header comment, per-file counting, `collect`, `report`, `render`),
  `test/rails/meting-tokens-mix.test.ts` (new file: the developer does not edit an existing test file).
- `docs/operations/token-baseline.md`, "How it is measured": a row for the context mix.
- `docs/operations/agent-doorloop.md:74`–`:77`: the list of what `pnpm meting:tokens` shows names the context mix.
- `docs/plans/backlog/framework-refactor.md`: the owner's text of 2026-12-18 in the same PR (B3, the developer
  comparison in stage E, and the §5 targets: tokens per accepted task as the token target, the consultant share
  reported only). It is the plan context of this measurement, so it is one topic.
- The existing test "JSON output has the documented shape" (`test/rails/meting-tokens.test.ts:111`) gains
  `mainContextMix`; the reason goes in the PR (R-TEST-02).

## Out of scope

- Fixed load (plan B2); script output (plan P15, B6); the developer comparison (plan stage E).
- Tokens instead of bytes: the mix is a relative measure of transcript text.
- Changing skills or agents.
- github-route/AC-19 (GitHub calls and their result bytes): built later in the same script; it reuses this
  `tool_use`/`tool_result` pairing, and its lines follow the mix.

## Test plan

1. The `developer` writes the tests of AC-1 to AC-4 first with small transcripts, red before the build, then builds.
2. Once by hand: `pnpm meting:tokens` on the local transcript directory, the mix in the PR.

## Open questions

- **OV-1 ✅ decided** — Only the context mix; the CI handover is dropped (owner, 2026-12-18).
