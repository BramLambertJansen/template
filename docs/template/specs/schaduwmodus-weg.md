---
status: approved # proposed | approved | withdrawn — the architect or the main session sets the status in the proposal, the owner's merge is the decision (ADR 0046); built follows from the AC coverage (ADR 0104)
namespace: schaduwmodus-weg
---

# Shadow mode removed

## Goal

Shadow mode (R-PRIN-13, ADR 0106, spec `schaduwmodus`) is gone with its register, ratchet channels, measurement flag,
gate and evidence output, and nothing on the floor (`.kit/floor.json`) depends on it (framework-refactor plan, stage D,
cleanup candidate 2; ticket 26).

V5 (`docs/vision.md`): shadow mode is above the floor, and its reason is gone. Its only user is `check-language`, which
ticket 25 removes with the English-conversion tooling. The tools that write a `Schaduw` record (`schaduwRegel`) have no
caller in a hook.

Owner decisions (2026-12-20): full route with this short removal spec; `check-language` is unhooked from the ratchet and
otherwise left for ticket 25; ADR 0106 and spec `schaduwmodus` are deleted, with no new ADR. R-CI-06 refuses a withdrawn
document in `docs/template/`, and git is the history. This spec records the decision.

## Roles and who sees what

n/a — no app role or permission changes. The role gate narrows: the reviewer's read form `pnpm metrics --schaduw` goes.

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no API route.

## Integration

n/a — no external service. `pr:verify` keeps reading check runs. It no longer reads the job logs of the `gate:fast`
parts.

## Copy the shape of

- `test/hooks/effect-test-gone.test.ts` — the shape of a removal test: a list of removed paths with `expectAbsent`, and
  the modules that stay are imported and inspected.

## Reuse and UX

- Existing components: n/a — no UI.
- States per screen: n/a — no UI.
- All visible text verbatim: the removed output lines are `schaduw: <naam>: <treffer>`,
  `schaduw-termijn: <naam> expires on …`, `Shadow hits unknown: …` and `No shadow hits in the gate:fast log.`. No new
  text is added.
- Focus order and keyboard: n/a — no UI.

## Acceptance criteria

- **schaduwmodus-weg/AC-1** — Withdrawn by ADR 0100 (point 4: a finished removal is shown in its own PR). Was: Given the repo after the build, when you look for `scripts/kit/schaduw.mjs` (withdrawn),
  `scripts/kit/meting-schaduw.mjs` (withdrawn), `.kit/schaduw.json`, `docs/template/adr/0106-schaduwmodus-met-tijdgrens.md`,
  `docs/template/specs/schaduwmodus.md`, `test/rails/schaduw-register.test.ts` (withdrawn), `test/rails/schaduw-termijn.test.ts` (withdrawn),
  `test/rails/schaduw-kit.ts` (withdrawn), `test/rails/meting-schaduw.test.ts` (withdrawn), `test/scripts/pr-verify-shadow.test.ts` (withdrawn) and the
  verbatim fixtures `docs__template__adr__0106-schaduwmodus-met-tijdgrens.md.json` and
  `docs__template__specs__schaduwmodus.md.json`, then none of them exists. The shared repo kit lives on as
  `test/rails/repo-kit.ts` without `SCHADUW_MODULE`, `SchaduwModule`, `laad`, `DREMPEL`, `controle`,
  `echteRegisterRijen`, `echteRegisterSpecs` and `zonder`, and no tracked file imports `schaduw-kit`. Test:
  `test/rails/schaduwmodus-weg.test.ts` (withdrawn)
- **schaduwmodus-weg/AC-2** — Withdrawn by ADR 0100 (point 4: a finished removal is shown in its own PR). Was: Given the ratchet module, when you import it, then `strict` has no key `schaduw-register`
  or `schaduw-termijn`, `meldingen` has no key `schaduw-termijn` or `schaduw`, there is no export `schaduw`, and no key of
  `checks`, `strict` or `meldingen` runs `check-language`. Test: `test/rails/schaduwmodus-weg.test.ts` (withdrawn)
- **schaduwmodus-weg/AC-3** — Given a green ratchet whose output holds a line that starts with `schaduw: `, when
  `gate:fast` reports, then that line is not shown, and the `⚠ ` lines are still shown. Test:
  `test/rails/gate-fast-warning.test.ts`
- **schaduwmodus-weg/AC-4** — Withdrawn by ADR 0100 (point 4: a finished removal is shown in its own PR). Was: Given the module `scripts/kit/pr-verify.mjs`, when you import it, then it has no export
  `shadowReport`, `shadowLines` or `gateFastParts`, and its source neither imports nor calls `jobLog`. Test:
  `test/rails/schaduwmodus-weg.test.ts` (withdrawn)
- **schaduwmodus-weg/AC-5** — Given a template with no `.kit/schaduw.json`, when `bringOut` runs, then the release goes
  through. Given a template where that file holds a row, then the release also goes through and the file is not read.
  Test: `test/scripts/template-release.test.ts`
- **schaduwmodus-weg/AC-6** — Given the role reviewer, when it runs `pnpm metrics --schaduw`, then the role gate denies
  it. `pnpm metrics --json` is still allowed. Test: `test/hooks/role-gate-read.test.ts`
- **schaduwmodus-weg/AC-7** — Withdrawn by ADR 0100 (point 4: a finished removal is shown in its own PR). Was: Given `docs/framework.md`, when you read it, then it defines no `R-PRIN-13`, and
  `docs/normen-vervallen.md` has the line `- R-PRIN-13 → geschrapt: shadow mode removed (framework-refactor stage D, ADR 0106 deleted)`
  under `## docs/framework.md`. Test: `test/rails/schaduwmodus-weg.test.ts` (withdrawn)
- **schaduwmodus-weg/AC-8** — Withdrawn by ADR 0100 (point 4: a finished removal is shown in its own PR). Was: Given `rails/hooks/lib/metrics.mjs` and `rails/hooks/lib/bilingual.mjs`, when you import
  them, then `meting.mjs` has no export `schaduwRegel`, and the shared word table has no concept `shadowEvent` and no flag
  `--schaduw`. Test: `test/rails/schaduwmodus-weg.test.ts` (withdrawn)
- **schaduwmodus-weg/AC-9** — Withdrawn by ADR 0132 (the part tests went). Was: Given an English-conversion part fixture whose base still holds a file or an AC id that
  this removal deletes, when the part helper of `test/scripts/helpers/english-part.ts` (withdrawn) judges it, then an entry in
  `removed` (`{ file, reason }`) covers a file with a Dutch unit at the base that is gone at the head, and an entry in
  `droppedAcIds` (`{ file, ac, reason }`) stands for an id the file named at the base and no longer names; each is red
  without a reason, a removed file still present or without a Dutch unit at the base is red, and a dropped id still named
  or also in `acIds` is red. The comment part helper checks `removed` the same way. Test:
  `test/scripts/english-part.test.ts` (withdrawn)

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| A metrics store still holds a `Schaduw` or `Shadow` record | `parse` no longer special-cases it, so `pnpm metrics` counts it like any other unknown event name. No hook ever wrote one, because `schaduwRegel` had no caller. `refusal-rule-id/AC-7` is rewritten to match (see Also affects) | n/a |
| `pnpm metrics --schaduw` run as owner or main session | The flag is unknown and ignored: the normal overview, exit 0, as for any other unknown flag of `pnpm metrics` today | n/a |
| An app that still has `.kit/schaduw.json` from an older release | It was always `[]` in an app (the release refused a filled register). Nothing reads it any more, and the app may delete it | n/a |
| A branch made before this PR that still changes `.kit/schaduw.json` | After main is brought in, the file is deleted on main, so git shows a conflict. Resolve it by deleting the file | n/a |

## Also affects

- `scripts/kit/ratchet.mjs`: the executor map `schaduw`, the channels and the import of `schaduw.mjs` and
  `check-language.mjs` go. `pnpm check:language` (`scripts/kit/check-language-cli.mjs`) stays as a manual command until
  ticket 25.
- `scripts/kit/metrics.mjs`, `rails/hooks/lib/metrics.mjs` (`schaduwRegel`), `scripts/kit/gate-fast.mjs`,
  `scripts/kit/pr-verify.mjs`, `scripts/kit/template-release.mjs` and `rails/hooks/lib/path-table.mjs`
  (`nederlandseSchaduwRegel`) lose their shadow parts. `scripts/kit/github-evidence.mjs` keeps `jobLog` and `logLines`
  because `pr-log.mjs` and `snapshot-from-ci.mjs` use them. Its doc comment stops naming `schaduwmodus/AC-22`.
- Role gate: `rails/hooks/lib/role-gate.mjs` drops `--schaduw` from the `pnpm metrics` read form.
- Shared word table (`rails/hooks/lib/bilingual.mjs`): the concept `shadowEvent` and the flag pair `--schaduw`/`--shadow`
  go. `.kit/parser-keywords.json`, `.kit/parser-dutch-words.json`, `.kit/rename-map.json` and `docs/glossary.md` change
  only as far as their strict checks (parser-keywords, bilingual-table, rename-map, glossary) demand once a literal or
  file is gone. The rest of the English-conversion data is ticket 25.
  `bilingual.mjs` line 157 (comment) and line 238 (`booleans`) change with it. For each removed file, its rows in
  `.kit/parser-keywords.json` go: the channel's rule "every listed literal still occurs" turns red otherwise. The same
  goes for a listed literal that only the removed shadow code held in a file that stays.
- `.claude/gates.json` and `scripts/kit/gates.mjs:23`: the `pnpm ratchet` description stops naming `schaduw-register`,
  `schaduw-termijn`, the `in shadow` part and the shadow notices. The fixture `test/rails/fixtures/path-table/gates-30cc352.json`
  is a frozen snapshot and stays.
- Living ACs in other approved specs: each is rewritten in place, with its test kept. None is withdrawn, because a
  withdrawal needs an accepted ADR (`rails/hooks/lib/ac-coverage.mjs:62`) and there is no new ADR:
  - `ci-log/AC-10`: only the red job reader.
  - `gate-basis/AC-7`: `schaduw.mjs` leaves the list.
  - `refusal-rule-id/AC-7`: `parse` skips a `Refusal` line, with no comparison to `Schaduw`.
  - `tests-naar-vermogen/AC-8`: under a green gate, `gate:fast` shows the `⚠ ` lines, and the "Changed by spec
    schaduwmodus" note goes.
  
  The English-conversion specs are `proposed`, so AC loss is not checked there (`scripts/kit/check-docs.mjs:331`). Where
  a removed file, test or flag forces it, their ACs are rewritten in place with "Changed by spec schaduwmodus-weg", so
  every AC keeps a test that holds: `english-conversion-expand/AC-7`, `AC-17`, `AC-18`, `AC-25`, `AC-38` and `AC-40`, and
  part B of `english-conversion-tools` (`check-language` leaves the ratchet). The rest of those specs, such as the
  `shadowKey` concepts that `english-conversion-expand/AC-18` still pins, is left for ticket 25. Their tests change only
  where the removed code forces it.
- `docs/template/specs/migratiepoorten.md:17`: "(R-PRIN-13: when in doubt, hard; no shadow)" loses the R-id.
- Tests that exercise shadow code but are not removed as a whole. Each changes only as far as the removal forces, and
  names this spec as the reason (R-TEST-02):
  - `test/hooks/metrics.test.ts`, `test/rails/gate-fast-warning.test.ts`, `test/scripts/ratchet-modules-loose.test.ts`
    and `test/scripts/template-release.test.ts`.
  - `test/hooks/role-gate-read.test.ts`: schaduwmodus/AC-20 and its allow cases. Its floor title `rolhek-lezen/AC-11`
    stays untouched.
  - `test/hooks/expand-reports.test.ts` (`schaduwRegel`, `shadowEvent`), `test/hooks/expand-cli-gate.test.ts`,
    `test/scripts/expand-cli.test.ts`, `test/scripts/expand-rids.test.ts`, `test/rails/gate-base.test.ts`,
    `test/hooks/refusal-rule-id.test.ts`, `test/rails/expand-config.test.ts` and
    `test/scripts/github-evidence-helpers.test.ts`.
  - `test/docs/english-docs-specs-m.test.ts` (withdrawn): the `schaduwmodus` row goes.
  - The verbatim fixtures of the rulebook that pin changed text: `docs__framework.md.json`, `docs__normen-vervallen.md.json`,
    and the `0071` and `0091` ADR fixtures.
  - Every importer of `test/rails/schaduw-kit.ts` (withdrawn): only the import path changes, to `test/rails/repo-kit.ts`.
  - English-conversion fixtures that a test resolves against the repo and that name a removed file or string (for example
    `test/scripts/fixtures/english-conversion/docs/deel-e/fixture.json` (withdrawn) and `strings/p.json`). Each changes only if its
    test turns red, and the PR names each forced change. Everything else in those fixtures is ticket 25.
- Rulebook and docs: R-PRIN-13 leaves `docs/framework.md` and goes into `docs/normen-vervallen.md` (R-DOC-07). The
  stale sentence "A check in shadow does not count as a check (R-PRIN-10)" leaves R-PRIN-13,
  `docs/template/specs/english-conversion-tools.md` (part B: `check-language` becomes a manual command, not a ratchet
  runner) and the header comment of `scripts/kit/check-language.mjs`. Also `docs/operations/agent-walkthrough.md`
  (lines 118–122 and 637–638), `docs/operations/running-tests.md` (lines 58–59), `docs/glossary.md` rows that name
  removed keys or flags, and the `scripts/kit/base.mjs` comment.
- ADR 0106 and spec `schaduwmodus` are deleted (R-CI-06; git is the history). A deleted spec raises no AC loss
  (`scripts/kit/check-docs.mjs:331`). In ADRs 0091 and 0071, the existing `Revised:` line that links 0106 is rewritten to
  say that the change by 0106 was removed by this spec (link to `../specs/schaduwmodus-weg.md`). 0091's objection to
  "only logging" stands again, and 0071 point 6 is again without a shadow form.
- `docs/roadmap.md`: the ticked item "Build ADR 0106" stays as history. Its `trigger:` and `Evidence:` paths that no
  longer exist are repointed to this spec and `test/rails/schaduwmodus-weg.test.ts` (withdrawn), with a note that shadow mode was
  removed. The Now item of the framework refactor is not ticked by this PR.
- `docs/english-conversion.md` (lines 60, 110, 134 and 496) and the comments in `scripts/kit/pr-verify.mjs` stop
  describing shadow mode as live.
- A changelog fragment in `docs/template-changelog.d/` for apps: `pnpm metrics --schaduw` and `.kit/schaduw.json` are
  gone.
- Floor: `.kit/floor.json` is unchanged. No floor test imports shadow code, and the only floor file that names shadow
  mode (`test/hooks/role-gate-read.test.ts`) does so outside its floor title `rolhek-lezen/AC-11`.

## Out of scope

- Removing `scripts/kit/check-language.mjs`, `check-language-cli.mjs`, `pnpm check:language`, their tests and the
  English-conversion data and fixtures (ticket 25). The fixtures under `test/scripts/fixtures/english-conversion/` that
  quote shadow text stay.
- Frozen history: built specs, changelog entries and ADRs that only mention shadow mode in passing, other than the
  `Revised:` lines above.
- Bringing back a shadow or probation form in any other shape.

## Test plan

- Developer: AC tests first (red), then the removal; `pnpm gate:fast` green locally.
- `pnpm check:floor` green with no `Floor-drop:` line. The PR body lists the floor test list before and after (the same
  41 entries).
- `pnpm check:budget` green. Removing files only lowers values. If a value grows, rewrite `.kit/budget.json` as the last
  commit, after main is brought in.
- CI evidence on the head SHA via `pnpm pr:verify <nr>`.

## Open questions

- **OV-1 ✅ decided** — Route: full route with this short removal spec (owner, 2026-12-20).
- **OV-2 ✅ decided** — `check-language`: unhooked from the ratchet here, deleted in ticket 25 (owner, 2026-12-20).
- **OV-3 ✅ decided** — ADR 0106 and spec `schaduwmodus`: deleted, with no new ADR. Withdrawing them in place is refused by
  R-CI-06 (owner, 2026-12-20, after the spec review).
