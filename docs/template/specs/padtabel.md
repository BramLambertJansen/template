---
status: approved # #537
namespace: padtabel
model: opus
---

# One path table

## Goal

How heavily a path is protected is stated in one place (`paden` in `.claude/gates.json`) and derived everywhere, without any
path becoming looser ([ADR 0079](../adr/0079-een-padtabel.md)); `.claude/decisions.json` loses its dead records.

**Check against framework §1.** Background: request from the owner (4 November 2026), findings A and B. No new dependency.
Affects the role gate, lane and agent merge (critical), hence this decision PR first.

## Roles and who sees what

| Role | Does | May not |
|---|---|---|
| every role | reads the level with `facts.mjs pad <pad>` | — |
| main session / developer | writes according to the derived level | change `gates.json` without a decision PR |
| architect, tester, reviewer | write within `schrijfrecht`, checked against the derived gates | write outside `schrijfrecht` |
| owner | merges the build PR, decides on the fallback | — |

## Data changes (with grants)

n/a — no migration, table or policy. There is a config shape, though:
`"paden": { "<glob>": { "schrijven"?: "gate"|"voorReview"|"altijdVragen", "besluit"?: "agent"|"eigenaar"|"besluit-pr" } }`.
Dropped: `gates`, `voorReview`, `altijdVragen`, `agentMerge.toegestaan` and `agentMerge.kritiek` (the "old lists"); the rest
stays, including `merge`, `jsonGates` and `agentMerge.codex`/`maxRegels`/`maxBytes`.

## Routes and error codes

n/a — no API route, permission or error code.

| Method | Path | Permission | Error codes |
|---|---|---|---|

## Integration

n/a — no external service.

## Copy the shape of

- `scripts/kit/agent-merge.mjs` (withdrawn): `leesMergeConfig` (missing or unreadable fails closed) and `padReden` (verdict
  per path). Withdrawn: the file was removed with ADR 0089 point 5.
- `rails/hooks/lib/role-gate.mjs`: `loadConfig` (shape of the derived `Config`, which stays the same).
- `scripts/kit/check-docs.mjs`: `agentMergeViolations` (every tracked path plus `examplePath` per glob). Withdrawn: since
  ADR 0089 point 5 the function only checks the mode `merge` and is called `mergeModeViolations`.
- `scripts/kit/facts.mjs`: `hoofdstuk <n>` (CLI shape with one argument, error message and exit 1).

## Reuse and UX

- Reused: `globMatch` (`rails/hooks/lib/role-gate.mjs`), `padReden` and `kritiekPad` (signature and messages unchanged,
  including "staat niet op agentMerge.toegestaan" and "staat op agentMerge.kritiek"), `examplePath` and `globsOverlap` (`check-docs.mjs`).
  Withdrawn with ADR 0089 point 5: `padReden` and `kritiekPad` were removed; `examplePath` only still exists as a test helper
  in `test/rails/path-table-kit.ts`.
- Existing components, states per screen, focus order: n/a, no UI.
- All visible text verbatim:
  - `facts.mjs pad <pad>`: `<pad>: schrijven <niveau> (<bronnen>), besluit <niveau> (<bronnen>)`. The sources are the globs
    that supply the winning value, comma-separated; if the value comes from the default, `standaard`. Free is called `vrij`.
  - without an argument: `Gebruik: node scripts/kit/facts.mjs pad <pad>` and exit 1.
  - check-docs, each time after `.claude/gates.json: paden.<glob>: `: `altijdVragen requires besluit besluit-pr`,
    `schrijven <niveau> with besluit agent`, `unknown <key or value> <x>`, `row without a column`, `duplicate key`,
    `a glob does not start with !`, `floor: needs altijdVragen and besluit-pr`; further `.claude/gates.json: paden next to
    the old lists` and `.claude/gates.json: old form without paden; convert the lists to paden (ADR 0079)`.

### How it works (binding)

1. **Reader.** `rails/hooks/lib/path-table.mjs` exports `pathLevel(pad, raw)` → `{ schrijven, besluit, bronnen }` and
   `derived(raw)` → `{ gates, voorReview, altijdVragen, kritiek, agentMerge: { toegestaan, kritiek } }`. Order:
   vrij < gate < voorReview < altijdVragen; agent < eigenaar < besluit-pr. Every matching row counts with its value or the
   default (vrij, eigenaar).
2. **Derivation, defensive.** `gates` = rows with schrijven ≥ gate, except a key that is literally equal to a file in
   `jsonGates`; `voorReview` = schrijven ≥ voorReview; `altijdVragen` = schrijven altijdVragen;
   `kritiek` = besluit-pr ∪ schrijven altijdVragen; `agentMerge.toegestaan` = rows with besluit `agent` and schrijven vrij;
   `agentMerge.kritiek` = every other row. So a path is only agent-mergeable if every matching row is `agent` and vrij.
   Withdrawn for points 1 and 2: `derived()` no longer returns `agentMerge`, agent merge is gone (ADR 0089 point 5);
   `pathsOf` still recognizes `agentMerge.toegestaan` and `agentMerge.kritiek` as the old shape.
3. **No fallback in the new shape.** The derived lists always exist; an empty list is `[]` and means empty, as
   `[]` does now. The fallbacks for a missing list (`voorReview ?? gates`, `altijdVragen ?? voorReview ?? gates`) apply only
   to the old shape. The floor in check-docs (step 6) prevents silently empty safeguards.
4. **Old shape.** *(withdrawn by ADR 0116: the old lists are unknown keys, so every reader throws; spec
   `english-conversion-contract`, D10. This also withdraws the old shape in points 2, 3 and 6 to 8, and the `voorReview`,
   `altijdVragen` and other Dutch keys and values, which are English since)* Was: without `paden`, `derived` passes the old lists on as they are (missing stays missing), with
   `kritiek` = the frozen list `OLD_CRITICAL` (the `KRITIEK` of `lane.mjs` at 30cc352) plus `altijdVragen ?? voorReview ?? gates`.
   `paden` next to one of the old lists: the reader throws, the caller fails closed.
5. **Unreadable row.** A row that is not an object, or has an unknown column or an unknown value, counts on reading as
   `{ schrijven: altijdVragen, besluit: besluit-pr }`. An empty row `{}` is readable and counts as vrij/eigenaar. `paden` not
   an object: the reader throws.
6. **check-docs.** Every reader of raw lists in `check-docs` goes through `derived`: `gatesViolations` (CODEOWNERS = derived
   gates plus `jsonGates` files), `askViolations` (Edit `ask` = derived `altijdVragen`), `writeRightViolations`
   (overlap of role globs with the derived gates), `agentMergeVorm` and `agentMergeViolations` (stays as a behaviour check
   per path: no path with schrijven ≠ vrij is agent-mergeable; withdrawn with ADR 0089 point 5, now `mergeModeViolations`
   for only the mode `merge`). New: the consistency rules, duplicate keys in the raw text
   (`JSON.parse` silently keeps the last), keys that start with `!`, `{}`, and the floor: `.github/**`, `.claude/hooks/**`,
   `.claude/settings.json`, `.claude/gates.json`, `.claude/gates.app.json` (since spec `app-padtabel`), `.claude/decisions.json`, `package.json` and `pnpm-lock.yaml` each have their
   own row with `altijdVragen` and `besluit-pr`. The old shape is red (migration message); the other rules then run on
   `derived` of the old shape. Dropped: `voorReview` ⊆ gates and `altijdVragen` ⊆ `voorReview`. Kept:
   `WRITE_RIGHT_FREE` (architect in `docs/adr/**` and `docs/specs/**`, tester in the test paths) and the exception for
   gates by file name (`**/` globs from `testpaden` do not count in the write-access check).
7. **Callers.** `loadConfig`, diff guard `leesConfig`, `leesMergeConfig`, `leesAgentMerge` and `agentMergeFouten` (also called
   directly by `pr:merge` on the `gates.json` of main) read through `derived` and return the same shape as now, plus
   `kritiek`. `kritiekPad(pad, config)` uses `config.kritiek`, and without that field the old rule. Withdrawn with ADR 0089
   point 5: the diff guard (`leesConfig`), `leesMergeConfig`, `leesAgentMerge`, `agentMergeFouten` and `kritiekPad` were removed; `pr:merge`
   only still reads the mode `merge`. `loadConfig` stays. Since ADR 0093 `pr:merge` reads the path table of main again, for the
   path check (spec agent-samenvoegen AC-3); there the old shape without `paden` counts as unreadable.
8. **decisions.json.** `readRegistry` accepts `{ version, requiredChecks }` and the old shape with `decisions`, and returns
   `decisions: []` if the key is missing. Every other key stays an error.

## Acceptance criteria

- **padtabel/AC-1** — Given rows `src/**` (agent) and `src/core/**` (gate), then `pathLevel('src/core/x.ts')` has schrijven
  gate and besluit eigenaar, in both orders of the rows. Test: `test/rails/path-table.test.ts`
- **padtabel/AC-2** — Given the fixture of 30cc352 (old lists plus `OLD_CRITICAL`) and the current `gates.json`, then for
  every path from `git ls-files` and every `examplePath` of a glob from both: role gate level new ≥ old; `kritiekPad` old true
  ⇒ new true; `padReden` (status `M` and `A`) old not null ⇒ new not null. Lasting test: a later PR that makes one path
  looser than the fixture is red. The parts about `padReden` and `kritiekPad` were withdrawn with ADR 0089 point 5
  (`agent-merge.mjs` and `kritiekPad` removed); the role gate level stays tested. Since ADR 0134 the two
  removed files `docs/roadmap.md` and `docs/roadmap-archief.md` of the old lists are left out. Test: `test/rails/path-table-equivalent.test.ts`
- **padtabel/AC-3** — A row with `altijdVragen` without `besluit-pr`, or schrijven ≥ gate with `agent`, gives the message from
  Reuse and UX. Test: `test/rails/check-docs-path-table.test.ts`
- **padtabel/AC-4** — An unknown column or value: check-docs red and `pathLevel` altijdVragen/besluit-pr for that glob.
  `{}`: check-docs red (`row without a column`) and `pathLevel` vrij/eigenaar for that glob. Test: `test/rails/path-table.test.ts`
- **padtabel/AC-5** — Given the `gates.json` of main in the new shape, `judgeMerge` reads the mode `merge` from it, merges a
  valid PR and does not merge without the mode `non-critical`. (b), the old shape, is withdrawn by ADR 0116: its keys are
  unknown, so `judgeMerge` finds no mode and does not merge; since ADR 0093 it already refused there, because the path table is then unreadable (spec
  agent-samenvoegen AC-3). Was: Given as the `gates.json` of main (a) the new shape or (b) the old shape of 30cc352: `leesAgentMerge`
  and `agentMergeFouten` give no "ontbreekt of is onleesbaar", and `judgeMerge` uses `codex`, `maxRegels` and
  `maxBytes` from the block. The path verdict (the diff guard job; `pr:merge` only reads the outcome via `guardRedenen`):
  `agentMerge(pr, verdict, configTekst)` from `scripts/kit/diff-guard.mjs` (withdrawn) is `ja` in (a) and (b) for a PR with only
  `src/web/x.ts` (example) and `nee` with `.claude/settings.json` added. Given (c) `paden` next to `gates`: `loadConfig` and `leesConfig`
  throw, `agentMerge` gives `nee`, and `judgeMerge` gives the reader error as the reason, without a crash, and does not merge.
  Withdrawn with ADR 0089 point 5 (templateregime AC-7): everything about `leesAgentMerge`, `agentMergeFouten`, `maxRegels`,
  `maxBytes`, `guardRedenen`, the diff guard and case (c). What remains: `judgeMerge` reads the mode `merge` from the
  `gates.json` of main in (a) and (b), merges a valid PR and does not merge without the mode `niet-kritiek`
  (`test/scripts/pr-merge-path-table.test.ts`). Test: `test/scripts/pr-merge-path-table.test.ts`
- **padtabel/AC-6** — Withdrawn by ADR 0116 — no reader knows the old shape any more; it is an error (english-conversion-contract/AC-1). Was: Given the old shape of 30cc352, then the readers return exactly the lists of 30cc352.
- **padtabel/AC-7** — CODEOWNERS is exactly the derived gates plus the `jsonGates` files; the Edit `ask` is exactly the
  derived `altijdVragen`; a deviation is red. Test: `test/rails/check-docs-path-table.test.ts`
- **padtabel/AC-8** — In the new shape, a `schrijfrecht` glob of architect, tester, reviewer or docs that overlaps a row with
  schrijven ≥ gate (e.g. docs: `docs/**`) gives the message `schrijfrecht of <rol> (<glob>) overlaps with gate <glob>`. Test: `test/rails/check-docs-path-table.test.ts`
- **padtabel/AC-9** — The same key twice in `paden` in the raw text, or a key `!x/**`, is red. Test: `test/rails/check-docs-path-table.test.ts`
- **padtabel/AC-10** — If the row `.claude/gates.json` is missing or has a lower level than altijdVragen/besluit-pr, then
  check-docs is red (floor); the same for every other floor path. Test: `test/rails/check-docs-path-table.test.ts`
- **padtabel/AC-11** — Withdrawn by ADR 0116 — a `gates.json` without `paths` is an error in every reader (english-conversion-contract/AC-1). Was: A `gates.json` without `paden` (old shape) gives the migration message in check-docs; hooks and scripts
  read it without an error.
- **padtabel/AC-12** — Withdrawn by ADR 0116 — `OLD_CRITICAL` served only the old shape and is gone; the frozen list lives in the fixture of AC-2. Was: `scripts/kit/lane.mjs` (withdrawn) no longer contains a path list for critical; `OLD_CRITICAL` is only in
  `path-table.mjs`, equal to the fixture.
- **padtabel/AC-13** — `facts.mjs pad docs/adr/0001-x.md` shows `schrijven gate (docs/adr/**)` and
  `besluit besluit-pr (docs/adr/**)`; `facts.mjs pad notities.md` shows `schrijven vrij (standaard), besluit eigenaar (standaard)`;
  without an argument exit 1 with the usage line. Test: `test/scripts/facts-path.test.ts`
- **padtabel/AC-14** — `.claude/decisions.json` has exactly `version` and `requiredChecks` (unchanged values); `readRegistry`
  reads it, and also the registry of 30cc352 with its 26 records. Test: `test/hooks/registry-path-table.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Unreadable row, `{}`, duplicate key | see How it works 5–6 and AC-4, AC-9 | n/a |
| Old shape, both shapes | an unknown key: every reader throws (english-conversion-contract/AC-1) | n/a |
| Path in `jsonGates` (`package.json`) | no gate for the role gate (keys guarded as now), though it is in voorReview, altijdVragen and kritiek | n/a |
| Path without a matching glob | vrij and eigenaar: no agent merge | n/a |
| App adds its own rows | in `.claude/gates.app.json`, not in `gates.json` (spec `app-padtabel`): only add or tighten, the floor also applies in the app | n/a |
| Old code reads the new `gates.json` or `decisions.json` from main | old readers throw or fall back to `['**']`: closed until a rebase | n/a |

## Also affects

- Code: `rails/hooks/lib/path-table.mjs` (new), `rails/hooks/lib/role-gate.mjs` (`loadConfig`; also via `check-document-status.mjs`,
  `document-status.mjs`, `functional-ui-status.mjs`), `scripts/kit/lane.mjs` (withdrawn) (`KRITIEK` gone), `scripts/kit/agent-merge.mjs` (withdrawn)
  (`leesMergeConfig`, `leesAgentMerge`, `agentMergeFouten`), `scripts/kit/pr-merge.mjs`, `scripts/kit/diff-guard.mjs` (withdrawn)
  (`leesConfig`), `scripts/kit/check-docs.mjs` (How it works 6), `scripts/kit/facts.mjs` (`pad <pad>`),
  `rails/hooks/lib/task-authority.mjs` (`readRegistry`). Removed since: `lane.mjs`, `agent-merge.mjs`,
  `diff-guard.mjs`, `check-document-status.mjs` and `functional-ui-status.mjs` (ADR 0089 point 5).
- Config: `.claude/gates.json` (`paden`, `$comment`), `.claude/decisions.json`, comment in `.github/CODEOWNERS`.
- Docs and instructions: `docs/framework.md` §8 (R-WORK-05 to the path table; R-WORK-10, R-WORK-24, R-ROLE-01/02) and §10 (R-REPO-01,
  R-REPO-03), `AGENTS.md` where it mentions "critical", `.claude/agents/developer.md` (step 3), `.claude/rules/core.md` (R-REPO-03),
  `CHANGELOG.md`. No R-id disappears.
- Revised marking (R-CI-05): ADR 0045 points 1, 7 and 9; 0046 points 27 and 28; 0062 point 2; 0069 point 1 (in this decision PR).
- Existing tests: see OV-1.

## Out of scope

- The structural safety nets in code (agent merge: `VANZELF_GELADEN`, `CONTRACT`, test paths, size, permission rules; lane:
  `BEKEND`, `INSTRUCTIONS`, migration rules; role gate: free `docs/specs/`), `schrijfrecht`, `zelfladend`, `gegenereerd`.
- A different level for a path than now (only `docs/adr/**` explicitly becomes `besluit-pr`).

## Test plan

- Unit: AC-1, AC-3, AC-4, AC-6 to AC-12 and AC-14 against `path-table.mjs`, the readers, `check-docs` and `readRegistry`; AC-5 with the
  fake API of `test/scripts/pr-merge.test.ts` (`judgeMerge`) and `agentMerge` from `scripts/kit/diff-guard.mjs` (withdrawn) (that part
  withdrawn with ADR 0089 point 5); AC-13 as a CLI test of `facts.mjs`.
- Equivalence (AC-2): fixture `test/rails/fixtures/padtabel/` with the `gates.json` of 30cc352 and `OLD_CRITICAL`; the test
  stays as a floor. The exact difference (only `docs/adr/**` stricter, for `kritiekPad`) is recorded once as evidence in
  the description of the build PR.
- Negative evidence in the PR: a temporary commit that removes one `besluit-pr`, with the red AC-2 and AC-10 as a link.
- **Safety net**: (1) consistency rules, floor, duplicate keys and the reader that fails closed take over the mirror rules;
  write access, agent merge behaviour per path and the old-shape message stay in check-docs (AC-8, AC-11); (2) evidence: AC-2, AC-6
  and the existing tests with the same expected outcomes green (OV-1); (3) metrics before and after: `pnpm reading-path` and
  `pnpm metrics --trend`, outcome in the PR; (4) fallback: one path looser than at 30cc352 ⇒ revert of the build PR, the owner
  decides (ADR 0079 point 9).

## Open questions

- **OV-1 ✅ decided** — Existing tests that read or assemble the raw shape of the real `gates.json`, or test a dropped
  rule, change in the build PR, each with a reason in the PR (R-TEST-02). The merge of this decision PR is the
  owner's approval for exactly this list (established at 30cc352). Every deviation from it (an added test, another group, another
  expected outcome) gets separate owner approval before the change (R-TEST-02).
  - **(i) Only reading or assembling converted, expected outcome the same:** in `test/rails/`: `spec-and-build.test.ts`
    (`altijdVragen()` from the raw text), `agent-merge.test.ts` (`aangepast` with old lists), `agent-merge-bytegrens.test.ts`
    (`gatesWith`), `agent-merge-zonder-codex.test.ts` (`metGrens`, `aangepast`, the block with `toegestaan`/`kritiek` on the real
    text), `lane.test.ts` (`voorReview: undefined` becomes a fixture in the old shape, otherwise it no longer tests anything),
    `check-docs-before-review.test.ts` and `check-docs-maintenance.test.ts` (the tests on the raw lists of the real
    `gates.json`), `shrink-on-norms.test.ts` (AC-4 splits the raw text on `"voorReview"`; becomes: the path is in the
    derived gates and `voorReview`); in `test/hooks/`: `role-gate-maintenance.test.ts` (`kaal`/`withKeys`), `role-gate-before-review.test.ts` ("voorReview
    ontbreekt" becomes a fixture in the old shape), `trusted-base-anchor.test.ts` (`BEFORE`), `authority-git.test.ts`
    (`replaceAll('".github/**",')` removes the row from `paden`).
  - **(ii) Rule dropped or new outcome:** `test/rails/check-docs-before-review.test.ts` (`docs:spiegel:voorreview-gates:*`:
    dropped), `test/rails/check-docs-maintenance.test.ts` (`altijdVragen` ⊆ `voorReview`: dropped), `test/rails/check-docs-gates.test.ts`
    and `test/rails/check-docs.test.ts` (fixture in the old shape: the expected keys get the migration message added),
    `test/scripts/app-init-template.test.ts` (withdrawn) (`toHaveProperty('gates')` becomes `toHaveProperty('paden')`).
  - **Stays unchanged:** fixtures in the old shape for the readers and tests that only use `loadConfig`/`leesConfig` on the real
    `gates.json`; the derived shape is the same.
- **OV-2 ✅ decided** — Strictest wins instead of first match (ADR 0079, Alternatives).
- **OV-3 ✅ decided (ADR 0079 point 6)** — The old shape is red in check-docs; otherwise an app silently stays on two shapes
  after a template merge. Hooks and scripts did accept it, for the transition and old commits, until ADR 0116.
