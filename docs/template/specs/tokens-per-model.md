---
status: approved
namespace: tokens-per-model
---

# Tokens per model in meting:tokens

Plan stage B5 and the D10 trial (`docs/plans/backlog/framework-refactor.md`, decision D10; ticket
`docs/plans/backlog/framework-refactor-tickets/05-tokens-per-model.md`). From 18 December 2026 the consultant runs on
Sonnet while review and specs stay on Opus. `pnpm meting:tokens` today counts tokens per role and lists only the model
names of a role (`scripts/kit/meting-tokens.mjs:104`, `:321`), so a role that used two models cannot be split, and the
trial cannot be measured. Ticket 06 (the `## Retro` heading from script numbers) and ticket 07 (starting measurements)
build on this split. The baseline protocol also still takes prompts and CI rounds from memory and the PR, while
`pnpm meting --branch <naam>` counts permission prompts from the session's hook events and CI rounds from `gh run list`
over the session's time window on that branch (`scripts/kit/meting.mjs:39`, `:55`, `:76`).

## Goal

`pnpm meting:tokens` reports, per role, one row per model with calls, input plus cache creation, cache read and output,
and the baseline protocol takes prompts and CI rounds from `pnpm meting --branch`.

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
own style (`countUsage`, `report`, `render`, `--json`), as `context-mix` did.

## Reuse and UX

- Components: n/a — command line.
- Counting: `countUsage` (`scripts/kit/meting-tokens.mjs:88`) adds, next to the role totals, the same four numbers to a
  per-model entry of that role: calls, input plus cache creation, cache read, output. The model is the `model` of the
  message, or `unknown` when it is missing (`:93`); `<synthetic>` is skipped as today (`:94`). Deduplication per message
  id and the run-wide `seen` set stay as they are, so a repeated id or a copied history adds nothing to any model.
- The role totals, `models` (names in first-seen order) and every other existing field keep their value and place.
- JSON: every entry of `roles` gains `perModel` after `models`: an array of
  `{ model, calls, inputAndCacheCreation, cacheRead, output }`, ordered by `calls` descending, then `model` in code-unit
  order (`<`, not `localeCompare`). The top-level keys and the keys of `total` do not change. A role's `perModel` sums to
  its own `calls`, `inputAndCacheCreation`, `cacheRead` and `output`.
- Text output: after the role table, a blank line, then the line `Tokens per model:` and a table with the header
  `| Role | Model | Calls | Input+create | Cache read | Output |` and `|---|---|---|---|---|---|`; one row per role and model,
  roles in the order of the role table, models in the `perModel` order. Number format as in the role table: input plus
  cache creation and cache read in millions with two decimals (`1.23M`), output in thousands (`45K`). A role without any
  counted call has no row. With no roles at all the table has only its header.
- No cost in dollars or any other currency, in text or JSON (owner decision 18 December 2026).
- Baseline protocol (`docs/operations/token-baseline.md`, "How it is measured"): the tokens row names the split per role and
  model; the rounds row takes CI rounds from `pnpm meting --branch <branch>` (`ci-rondes`) and review rounds from
  `pnpm meting --pr-tabel --branch <branch>`; a new row takes permission prompts from `pnpm meting --branch <branch>`
  (`permissievragen`, from the hook events; `ci-rondes` comes from `gh run list` and is `onbekend` without `gh`), run at the
  end of the session like `meting:tokens`, because the metrics store lives in the container. The verbatim brief names only
  `meting:tokens` and changes in ticket 02; until then the lead session runs `pnpm meting --branch` after the run, and the
  protocol says so.
- `HELP` (`scripts/kit/meting-tokens.mjs:24`): "Tokens per role and model".
- Focus order and keyboard: n/a — no UI.

## Acceptance criteria

Entry points: `collect` on a temporary directory, `report` and `render`.

- **tokens-per-model/AC-1** — Given a main transcript with, in this line order, a message on `model-b` (id `b1`), a message
  on `model-a` (id `a1`), the same id `a1` again on a line with the model `model-z`, a `<synthetic>` message, a message
  without `model` and a second message on `model-a` (id `a2`), when it is reported, then the main role's `perModel` holds
  exactly the rows `model-a` (2 calls), `model-b` (1 call) and `unknown` (1 call), in that order (not the first-seen order),
  no row for `model-z` or `<synthetic>`, each row with the input plus cache creation, cache read and output of its own
  messages (`a1` counted once, from its first line), and the rows sum to the main role's totals. Test:
  `test/rails/meting-tokens-model.test.ts` (new)
- **tokens-per-model/AC-2** — Given a directory with that main transcript, a developer subagent transcript on `model-b` and
  a reviewer subagent transcript with one message on `model-b` and then one on `Model-C` (subagent message ids not used in
  the main transcript, since `seen` is shared over the run), when `collect` and `report` run,
  then the developer's `perModel` holds only its own `model-b` row, the main role's rows are those of AC-1, and the
  reviewer's rows are `Model-C`, then `model-b` (equal calls, code-unit order; first-seen order and `localeCompare` both
  give the reverse). Test: `test/rails/meting-tokens-model.test.ts` (new)
- **tokens-per-model/AC-3** — Given the directory of AC-2 with token numbers chosen so that every cell of the per-model
  table differs as rendered (at least 1M for input plus cache creation and cache read, at least 1K for output), when the text output is
  rendered, then after the role table it holds the line `Tokens per model:`, the header of Reuse and UX and exactly the
  expected rows, per role and model in the order of Reuse and UX with the number format of the role table; and neither the
  text nor the JSON output holds a `$` sign or the word `cost` in any letter case. Test:
  `test/rails/meting-tokens-model.test.ts` (new)
- **tokens-per-model/AC-4** — Given the directory of AC-2, when the JSON output is produced, then every role has
  `perModel` directly after `models`, and every row has exactly the keys `model`, `calls`, `inputAndCacheCreation`,
  `cacheRead`, `output` in that order. The top-level shape stays pinned by the existing test
  (`test/rails/meting-tokens.test.ts:115`). Test: `test/rails/meting-tokens-model.test.ts` (new)

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| A message without `model` | counted under the model `unknown` | n/a |
| The model `<synthetic>` | skipped, as today: no row, no call | n/a |
| A message id repeated over lines | counted once, under the model of its first line | n/a |
| A role whose transcripts hold no counted call | no row in the per-model table, `perModel` empty | n/a |
| Broken JSON line | skipped, as today | n/a |

## Also affects

- `scripts/kit/meting-tokens.mjs` (header comment, `HELP`, `Role` typedef, `newRole`, `countUsage`, `report`, `render`);
  `test/rails/meting-tokens-model.test.ts` (new file: the developer does not edit an existing test file). The existing
  tests in `test/rails/meting-tokens.test.ts` and `test/rails/meting-tokens-mix.test.ts` stay unchanged and green.
- `docs/operations/token-baseline.md`, "What can be measured where" and "How it is measured": per-model split, and
  `pnpm meting --branch` for prompts and CI rounds.
- `docs/operations/agent-doorloop.md:87`: the list of what `pnpm meting:tokens` shows names the per-model rows.
- A changelog fragment in `docs/template-changelog.d/`.
- `docs/template/specs/github-route.md:244` (github-route/AC-19, not built): it extends `report` and `render` of the same
  script; this spec adds no top-level JSON key, so AC-19 meets only the existing shape test.
- The ticket file is not changed, as with ticket 04 (#1529).
- No check, hook, migration or permission changes.

## Out of scope

- Cost in dollars or any currency (owner decision 18 December 2026).
- A total per model over all roles: it would change the keys of `total`; ticket 06 can sum the rows.
- Splitting input from cache creation: the existing reports combine them (`Input + cache creation`), and the per-model rows
  follow that.
- The verbatim baseline brief and the lite and full briefs (ticket 02); the retro block (ticket 06).

## Test plan

1. The `developer` writes the tests of AC-1 to AC-4 first, red before the build, then builds.
2. Once by hand: `pnpm meting:tokens ~/.claude/projects/-home-user-template` in this cloud session, the per-model table in
   the PR.

## Open questions

- **OV-1** — Should input and cache creation be split in the per-model rows? Recommendation: no; keep the combined
  `Input+create` column of the role table and the baseline tables, so runs stay comparable.
- **OV-2** — Should there be a total per model over all roles? Recommendation: no; it changes the `total` keys and an
  existing test, and the per-role rows already give the D10 split.
