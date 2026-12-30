---
status: approved # #406
namespace: meting-kerncijfers
---

# Metrics: key figures per PR

## Goal

Make five key figures measurable per PR, so that it shows whether the compact knowledge base saves tokens and lead time (roadmap: "Follow-up compact knowledge base", V2).

The baseline of the reading-path is taken with `pnpm reading-path --ref <sha>` (before #385: new feature 124232 B, light fix 14163 B, review 100352 B); the target (new feature ≤ 25 KB) is not an acceptance criterion of this spec.

## Roles and who sees what

n/a — local tool for the owner and the main session; it only reads `<git common dir>/agent-meting` and `gh run list`.

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no routes.

## Integration

n/a — no external service of the app; `gh run list` is a local CLI call of the metrics tool.

## Copy the shape of

n/a — no app code; it extends `scripts/kit/metrics.mjs` and `rails/hooks/lib/metrics.mjs`.

## Reuse and UX

n/a — no UI. The table is markdown for the PR description.

## Acceptance criteria

- **meting-kerncijfers/AC-1** — Given an `Agent` or `Task` call, when the hook determines the key, then it is `agent <type>` for a `subagent_type` of a letter followed by at most 63 lowercase letters, digits or hyphens, otherwise `agent`; prompt, description and other fields never end up in the metrics record. `EVENTS` stays unchanged (compacte-kennisbasis-rails/AC-13). Test: `test/rails/metrics-key-figures-key.test.ts`
- **meting-kerncijfers/AC-2** — Given `pnpm metrics --pr-tabel --branch <b>`, then there is a markdown table with lead time (last minus first event time), review rounds (calls of `agent reviewer`, deduplicated by ID), CI red (gh runs with conclusion failure; unknown on a gh error, never 0) and refusals (as an upper bound); `--json` gives the same fields under `prTable`. A `PreToolUse` of the tool `Agent` or `Task` without a Post does not count as a refusal (a command or path named `agent` does); without `--branch` it gives an error message and exit 1. Test: `test/rails/metrics-key-figures-pr-table.test.ts`
- **meting-kerncijfers/AC-3** — Given `pnpm reading-path [--json] [--ref <ref>]`, then per scenario (nieuwe-feature, lichte-fix, review) it shows the bytes of the mandatory reading-path and the missing files (which count as 0); with `--ref` it reads from git; an invalid ref or a ref starting with `-` gives an error message and exit 1 without git argument injection. Test: `test/rails/metrics-key-figures-reading-path.test.ts`
- **meting-kerncijfers/AC-4** — `package.json` contains the script `leespad`. Test: `test/rails/metrics-key-figures-reading-path.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Branch without events | lead time `onbekend`, counters 0 | n/a |
| gh fails or times out | CI red `onbekend` | n/a |
| File missing at a ref | counts 0, listed in `missing` | n/a |
| Invalid or `-` ref | error message, exit 1 | n/a |

## Also affects

`docs/operations/agent-walkthrough.md` ("Reading measurements").

## Out of scope

A gate on the figures, a new hook registration in `settings.json` and the distinction between false and justified refusals.

## Test plan

`test/rails/metrics-key-figures-key.test.ts`, `-pr-tabel.test.ts`, `-leespad.test.ts` and `-review.test.ts`.

## Open questions

None.
