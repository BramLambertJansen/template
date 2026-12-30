---
status: approved
namespace: tokens-per-model
---

# Tokens per model in meting:tokens

Plan stage B5 and the D10 trial (`docs/plans/backlog/framework-refactor.md`, decision D10; ticket
`docs/plans/backlog/framework-refactor-tickets/05-tokens-per-model.md`). From 18 December 2026 the consultant runs on
Sonnet while review and specs stay on Opus. `pnpm metrics:tokens` today counts tokens per role and lists only the model
names of a role (`scripts/kit/metrics-tokens.mjs:104`, `:321`), so a role that used two models cannot be split, and the
trial cannot be measured. Ticket 06 (the `## Retro` heading from script numbers) and ticket 07 (starting measurements)
build on this split. The baseline protocol also still takes prompts and CI rounds from memory and the PR, while
`pnpm metrics --branch <naam>` counts permission prompts from the session's hook events and CI rounds from `gh run list`
over the session's time window on that branch (`scripts/kit/metrics.mjs:39`, `:55`, `:76`).

## Goal

`pnpm metrics:tokens` reports, per role, one row per model with calls, input plus cache creation, cache read and output,
and the baseline protocol takes prompts and CI rounds from `pnpm metrics --branch`. Since 23 December 2026 it also reports
what those tokens cost at list price, split in input, cache write, cache read and output.

## Roles and who sees what

Whoever runs `pnpm metrics:tokens` (read-only, local transcripts, no network). Built by the `developer` (template
maintenance mode, `scripts/**` is `voorReview`; named in the PR; the cost part by the main session); the owner merges.

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no API route, permission or error code.

## Integration

n/a — no external service; the script reads local files only.

## Copy the shape of

n/a — no app code, so no path from `docs/golden-path.md` applies; the change extends `scripts/kit/metrics-tokens.mjs` in its
own style (`countUsage`, `report`, `render`, `--json`), as `context-mix` did.

## Reuse and UX

- Components: n/a — command line.
- Counting: `countUsage` (`scripts/kit/metrics-tokens.mjs:88`) adds, next to the role totals, the same four numbers to a
  per-model entry of that role: calls, input plus cache creation, cache read, output. The model is the `model` of the
  message, or `unknown` when it is missing (`:93`); `<synthetic>` is skipped as today (`:94`). Deduplication per message
  id and the run-wide `seen` set stay as they are, so a repeated id or a copied history adds nothing to any model.
- The role totals, `models` (names in first-seen order) and every other existing field keep their value and place.
- JSON: every entry of `roles` gains `perModel` after `models`: an array of
  `{ model, calls, inputAndCacheCreation, cacheRead, output }`, ordered by `calls` descending, then `model` in code-unit
  order (`<`, not `localeCompare`). The keys of `total` do not change; `cost` is added below. A role's `perModel` sums to
  its own `calls`, `inputAndCacheCreation`, `cacheRead` and `output`.
- Text output: after the role table, a blank line, then the line `Tokens per model:` and a table with the header
  `| Role | Model | Calls | Input+create | Cache read | Output |` and `|---|---|---|---|---|---|`; one row per role and model,
  roles in the order of the role table, models in the `perModel` order. Number format as in the role table: input plus
  cache creation and cache read in millions with two decimals (`1.23M`), output in thousands (`45K`). A role without any
  counted call has no row. With no roles at all the table has only its header.
- **Cost at list price** (owner decision 23 December 2026: from now on the price stands next to the tokens; it replaces
  "no cost in dollars" of 18 December 2026). Raw tokens mislead: on Opus 5.6 a 1-hour cache write costs 40 times a cache read.
  - Prices live in one table, `scripts/kit/token-prices.mjs`: dollars per million tokens for input, 5-minute cache write,
    1-hour cache write, cache read and output per model, with `PRICES_SOURCE` (Anthropic's price page) and `PRICES_DATE` (the day
    it was read). Nothing is fetched at run time. A price change or a new model means reading that page again and changing the
    table and its date together. The table holds the Fable, Opus, Sonnet and Haiku models from 4.5 (Haiku) and 4.6 (the others) on;
    the agents use Opus 5.6 and Sonnet 5.6.
  - The cost is computed per call, because Claude Haiku 5.5 has higher prices for a prompt over 100,000 tokens (input, cache
    writes and cache reads together). The cache write is split by `usage.cache_creation` (`ephemeral_5m_input_tokens`,
    `ephemeral_1h_input_tokens`); what that split does not cover counts at the 5-minute price, the API's default. A date
    suffix on the model (`-20251001`) is ignored.
  - A call has **no list price** when the model is not in the table, or when it ran with `speed` `fast` or `inference_geo`
    `us` (other rates apply). It is never shown as zero: it counts in `unpricedCalls`.
  - JSON: every `perModel` row gains `cost` as last key, and the top level gains `cost` after `total`. Both hold
    `{ input, cacheWrite, cacheRead, output, total, unpricedCalls }`: dollars rounded to 6 decimals over the priced calls, or
    `null` for all five amounts when there are calls and none has a price. The top-level `cost` also holds `unpricedModels`
    (names in code-unit order), `pricesDate` and `pricesSource`.
  - Text: after the per-model table, a blank line, the line `Cost per model in dollars, at list price of <date> (<source>):`
    and a table with the header `| Role | Model | Input | Cache write | Cache read | Output | Total |`, the rows in the order of
    the per-model table and, when there are rows, a last row `| all | all | … |` with the sums. Amounts have two decimals
    (`$1.23`). A row without any price shows `?` in every amount; a row, or the `all` row, with some calls without a price
    shows its total as `$1.23 + ?`; its other amounts are the part that has a price, without a mark. The total line becomes
    `Total tokens <n>; cost <total> at list price; cache-read share of input <n>%`, where `<total>` is the Total cell of the `all`
    row (`$0.00` without any call), with
    ` (<n> calls without a list price: <models>)` after `at list price` when there are such calls (`1 call` for one);
    a model with a price is named there too when some of its calls ran at other rates.
  - It is an estimate from the transcripts. Calls that Claude Code does not write there (such as the one that makes a
    compaction summary) and the price of web searches are missing, so `total_cost_usd` of Claude Code can be higher. On a subscription it is not the bill.
- Baseline protocol (`docs/operations/token-baseline.md`, "How it is measured"): the tokens row names the split per role and
  model; the rounds row takes CI rounds from `pnpm metrics --branch <branch>` (`ci-rondes`) and review rounds from
  `pnpm metrics --pr-tabel --branch <branch>`; a new row takes permission prompts from `pnpm metrics --branch <branch>`
  (`permissievragen`, from the hook events; `ci-rondes` comes from `gh run list` and is `onbekend` without `gh`), run at the
  end of the session like `metrics:tokens`, because the metrics store lives in the container. The verbatim brief names only
  `metrics:tokens` and changes in ticket 02; until then the lead session runs `pnpm metrics --branch` after the run, and the
  protocol says so.
- `HELP` of `scripts/kit/metrics-tokens.mjs`: tokens per role and model and their cost at list price, an estimate.
- Focus order and keyboard: n/a — no UI.

## Acceptance criteria

Entry points: `collect` on a temporary directory, `report` and `render`.

- **tokens-per-model/AC-1** — Given a main transcript with, in this line order, a message on `model-b` (id `b1`), a message
  on `model-a` (id `a1`), the same id `a1` again on a line with the model `model-z`, a `<synthetic>` message, a message
  without `model` and a second message on `model-a` (id `a2`), when it is reported, then the main role's `perModel` holds
  exactly the rows `model-a` (2 calls), `model-b` (1 call) and `unknown` (1 call), in that order (not the first-seen order),
  no row for `model-z` or `<synthetic>`, each row with the input plus cache creation, cache read and output of its own
  messages (`a1` counted once, from its first line), and the rows sum to the main role's totals. Test:
  `test/rails/metrics-tokens-model.test.ts`
- **tokens-per-model/AC-2** — Given a directory with that main transcript, a developer subagent transcript on `model-b` and
  a reviewer subagent transcript with one message on `model-b` and then one on `Model-C` (subagent message ids not used in
  the main transcript, since `seen` is shared over the run), when `collect` and `report` run,
  then the developer's `perModel` holds only its own `model-b` row, the main role's rows are those of AC-1, and the
  reviewer's rows are `Model-C`, then `model-b` (equal calls, code-unit order; first-seen order and `localeCompare` both
  give the reverse). Test: `test/rails/metrics-tokens-model.test.ts`
- **tokens-per-model/AC-3** — Given the directory of AC-2 with token numbers chosen so that every cell of the per-model
  table differs as rendered (at least 1M for input plus cache creation and cache read, at least 1K for output), when the text output is
  rendered, then after the role table it holds the line `Tokens per model:`, the header of Reuse and UX and exactly the
  expected rows, per role and model in the order of Reuse and UX with the number format of the role table. Test:
  `test/rails/metrics-tokens-model.test.ts`
- **tokens-per-model/AC-4** — Given the directory of AC-2, when the JSON output is produced, then every role has
  `perModel` directly after `models`, and every row has exactly the keys `model`, `calls`, `inputAndCacheCreation`,
  `cacheRead`, `output`, `cost` in that order. The top-level shape stays pinned by the existing test in
  `test/rails/metrics-tokens.test.ts`, which gains `cost` after `total`. Test: `test/rails/metrics-tokens-model.test.ts`
- **tokens-per-model/AC-5** — Given the usage of two real calls of 23 December 2026 (one on Sonnet 5.6, one on Opus 5.6, each
  with a 1-hour cache write), when the cost is computed, then each total equals the `total_cost_usd` Claude Code gave, to 9
  decimals: Sonnet with 4 input, 35,263 write, 63,960 read and 66 output tokens $0.148116, Opus with 4, 34,914, 63,611 and 73
  $0.2935102. Opus 5.6, Sonnet 5.6 and both prices of Haiku 5.5 are checked per kind against literal dollars from the price page,
  and every model in the table keeps the page's ratios: a 5-minute write 1.25 times and a 1-hour write 2 times its input price. A 5-minute write, a write without a split, a model with a date suffix, and a Haiku 5.5 prompt of exactly 100,000 and
  of 100,001 tokens (cache reads and writes included) each get their own price. A model outside the table, `speed` `fast` and
  `inference_geo` `us` give no price. `PRICES_DATE` is an ISO date and `PRICES_SOURCE` a page of `platform.claude.com`. Test:
  `test/scripts/token-prices.test.ts`
- **tokens-per-model/AC-6** — Given a main transcript with calls on two priced models and one model without a price, and a
  subagent with a priced and a `fast` call on one model, when the text and the JSON are produced, then the cost table, its `all`
  row and the total line are exactly those of Reuse and UX (`?` for the model without a price, `+ ?` for the partly priced
  ones), the JSON holds the same amounts to 6 decimals, the row without a price has `null` amounts, and a repeated message id
  adds no cost. Without any call: only the header of the table, and `cost $0.00 at list price`. Test:
  `test/rails/metrics-tokens-cost.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| A message without `model` | counted under the model `unknown` | n/a |
| The model `<synthetic>` | skipped, as today: no row, no call | n/a |
| A message id repeated over lines | counted once, under the model of its first line | n/a |
| A role whose transcripts hold no counted call | no row in the per-model table, `perModel` empty | n/a |
| Broken JSON line | skipped, as today | n/a |
| A model without a list price | `?` in the cost table, counted in `unpricedCalls`, named in the total line | n/a |

## Also affects

- `scripts/kit/metrics-tokens.mjs` (header comment, `HELP`, `Role` typedef, `newRole`, `countUsage`, `report`, `render`);
  `test/rails/metrics-tokens-model.test.ts` (new file). The tests in `test/rails/metrics-tokens-mix.test.ts` stay unchanged and green.
- Cost (23 December 2026): `scripts/kit/token-prices.mjs` (new; the prices and the cost of one call), `scripts/kit/token-cost.mjs`
  (new; sums, table and total text, exported `costHeading`, `costTable`, `costText`), `scripts/kit/metrics-tokens.mjs`,
  `scripts/kit/retro.mjs` (spec `retro`, AC-3). `Input+create` stays one column in the token tables (OV-1); only the cost
  splits input from cache write. Existing tests change because the behaviour does: the no-cost assertions of
  `metrics-tokens-model.test.ts` and `retro.test.ts` go, and `retro.test.ts` expects the cost lines; the shape tests of
  `metrics-tokens.test.ts` and of AC-4 gain `cost`; AC-1 and AC-2 compare the token keys only; in AC-3 the cost line follows the
  token table.
- `docs/operations/token-baseline.md`, "What can be measured where" and "How it is measured": per-model split, and
  `pnpm metrics --branch` for prompts and CI rounds.
- `docs/operations/measurements.md`: the list of what `pnpm metrics:tokens` shows names the per-model rows.
- A changelog fragment in `docs/template-changelog.d/`.
- `docs/template/specs/github-route.md:244` (github-route/AC-19, not built): it extends `report` and `render` of the same
  script; since 23 December 2026 the top level also holds `cost`, so AC-19 builds on that shape.
- Ticket 05 names the owner decision of 23 December 2026 next to the one it replaces.
- No check, hook, migration or permission changes.

## Out of scope

- Fetching prices at run time, other currencies, fast-mode, batch and data-residency rates, and the price of web searches.
- A total per model over all roles: it would change the keys of `total`; ticket 06 can sum the rows.
- Splitting input from cache creation: the existing reports combine them (`Input + cache creation`), and the per-model token rows
  follow that.
- The verbatim baseline brief and the lite and full briefs (ticket 02); the rest of the retro block (ticket 06, spec `retro`).

## Test plan

1. The builder writes the tests of AC-1 to AC-6 first, red before the build, then builds.
2. Once by hand: `pnpm metrics:tokens ~/.claude/projects/-home-user-template` in this cloud session, the per-model table in
   the PR.

## Open questions

- **OV-1** — Should input and cache creation be split in the per-model rows? Recommendation: no; keep the combined
  `Input+create` column of the role table and the baseline tables, so runs stay comparable.
- **OV-2** — Should there be a total per model over all roles? Recommendation: no; it changes the `total` keys and an
  existing test, and the per-role rows already give the D10 split.
