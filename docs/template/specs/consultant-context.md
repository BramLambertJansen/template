---
status: proposed
namespace: consultant-context
---

# Small consultant context

Plan stage B3 (`docs/plans/backlog/framework-refactor.md`), owner decision 2026-12-18. The main session (the consultant)
used 73.3 % of the tokens of baseline run 3 with an average context of 251K (`docs/operations/token-baseline.md`). A
measurement of 16 local main-session transcripts (1,224 calls, 2026-12-18) found that test and log output is small (under
1 % of re-read bytes for `pr:verify` and `pr:log` together), while every call of the main session re-reads its whole
context. So the lever is who makes the calls, not how long the output is.

## Goal

The main session hands CI fix work to a subagent with a small context, and `pnpm meting:tokens` shows what fills the main
session's context, so run 4 can prove the gain.

## Roles and who sees what

`pnpm meting:tokens`: whoever runs it (read-only, local transcripts). CI loop: the main session keeps `pr:verify` and
`pr:log` (evidence only counts when the main session runs it, ADR 0084 point 5) and the push; the fix goes to a fresh
`developer`, or to the `tester` when the red is in a test the tester wrote in this PR (the developer does not change those
tests, `.claude/agents/developer.md` point 3).

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no API route, permission or error code.

## Integration

n/a — no external service; the script reads local files only.

## Copy the shape of

n/a — no app code, so no path from `docs/gouden-pad.md` applies; the change extends `scripts/kit/meting-tokens.mjs` in its
own style (`report`, `render`, `--json`).

## Reuse and UX

- Components: n/a — command line and skill text.
- Context mix (`meting:tokens`): over the main-session transcripts only (not subagents, not lines with `isSidechain`
  true), every `tool_result` block gets a source key from the `tool_use` it answers: `Bash <first word>`, for `pnpm`,
  `node`, `git` and `gh` the first two words; `Read <first two path segments relative to the repository>` (else the file
  name); `Agent <subagent_type>`; `Skill <skill>`; otherwise the tool name; no matching `tool_use`: `unknown`. Its size is
  the length of its text (string, or the sum of `text` parts). Its weight is size × the number of counted calls after it
  in the same transcript, up to the next line with `type` `system` and `subtype` `compact_boundary`. Fixed load
  (system prompt, listings, attachments) is not in the mix; `Min ctx` already shows it.
- Text output: after the tool-call line, `Main context mix (share of re-read bytes):` followed by at most 10 rows
  `<share>% <key> (<n> results, <KB> KB)`, highest weight first; with no tool results: `Main context mix: none`.
- JSON: `mainContextMix`, every key as `{ key, results, bytes, weight, share }`, highest weight first.
- Skill `opleveren`, CI loop step 3: on red the main session runs `pnpm pr:log <nr>` and hands only its cause lines, the
  PR number, the branch, the spec and the ACs to a fresh `developer` (or the `tester`, see Roles); that agent fixes,
  runs the targeted checks and commits; the main session pushes and waits with `pr:verify` again. The main session does
  not read job logs, edit files or run tests for a CI fix itself. The fallback form (red jobs and logs through `gh api`)
  stays, for the main session, when `pr:log` does not work.
- Focus order and keyboard: n/a — no UI.

## Acceptance criteria

- **consultant-context/AC-1** — Given a main-session transcript with `tool_use` blocks for `Bash` (`pnpm pr:verify 7`,
  `git grep -n x`, `sed -n 1p f`), `Read` and `Agent` and their `tool_result` blocks, when `report` runs, then
  `mainContextMix` holds one row per source key as in Reuse and UX with the right `results`, `bytes` and `weight`, sorted
  by weight, and the shares add up to 100 within rounding. Test: `test/rails/meting-tokens.test.ts`
- **consultant-context/AC-2** — Given a result before a `compact_boundary` line, then its weight counts only the calls
  between the result and that line; given a result without a matching `tool_use`, then its key is `unknown`. Test:
  `test/rails/meting-tokens.test.ts`
- **consultant-context/AC-3** — Given tool results in a subagent transcript or on a line with `isSidechain` true, then
  they are not in `mainContextMix`; given no tool results at all, then the text output says `Main context mix: none` and
  the JSON holds an empty array. Test: `test/rails/meting-tokens.test.ts`
- **consultant-context/AC-4** — Given main-session tool results with more than 10 source keys, then the text output
  lists exactly the 10 with the highest weight in the row form of Reuse and UX, and the JSON lists all. Test:
  `test/rails/meting-tokens.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| A `tool_result` with no matching `tool_use` | key `unknown` | n/a |
| A result after the last call | weight 0, still counted in `results` and `bytes` | n/a |
| Broken JSON line | skipped, as today | n/a |

## Also affects

- `scripts/kit/meting-tokens.mjs` (header comment, `report`, `render`), `test/rails/meting-tokens.test.ts`.
- `.claude/skills/opleveren/SKILL.md` CI loop step 3 (owner path; the owner merges).
- `docs/operations/token-baseline.md`: "How it is measured" names the context mix.
- `docs/plans/backlog/framework-refactor.md` B3: what is done and what is dropped (compacting at phase ends: the main
  session cannot run `/compact` itself; output capping: measured small).

## Out of scope

- Fixed load (plan B2): plugins, MCP servers and listings, switched off in the owner's settings.
- `pr:verify --watch` printing only changes (plan B6); `pr:log` for the developer (role gate change).
- Tokens instead of bytes: the mix is a relative measure of the transcript text.

## Test plan

1. Unit tests in `test/rails/meting-tokens.test.ts` for AC-1 to AC-4 with small in-memory transcripts, failing before the
   build.
2. The skill change has no AC: its proof is baseline run 4 (plan stage E), where the main session's share and average
   context are compared with run 3 and the context mix shows what remains.
3. Once by hand: `pnpm meting:tokens` on the local transcript directory, output in the PR.

## Open questions

- **OV-1 ✅ decided** — Build B3 as these two parts (owner, 2026-12-18).
