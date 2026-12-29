---
status: approved # #452
namespace: meting-stuurt
---

# Metrics that steer: difference from the base, real reading-path, recalibration with a trigger

## Goal

Metrics notices fire only on a change and appear on the PR, the reading-path counts what an agent must read, and recalibration happens when a phase closes ([ADR 0070](../adr/0070-meting-die-stuurt.md)). Background: findings L5, L6 and L7 of the review of main on 2 November 2026.

## Roles and who sees what

n/a — `pnpm reading-path`, `pnpm metrics --trend`, `facts.mjs`, `check:roadmap`, `ratchet` and the CI job `gate:fast`; no app users.

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no routes.

## Integration

n/a — no external service.

## Copy the shape of

- `scripts/kit/reading-path.mjs` — `--ref` (metrics from a git ref) for measuring the base
- `scripts/kit/check-roadmap.mjs` (withdrawn) — the base as `git merge-base origin/main HEAD`, and the error message with `::error::` in CI
- `scripts/kit/metrics-trend.mjs` — `trend()` and `getal()` (rounding to two decimals)
- `scripts/kit/facts.mjs` — `--alle` for `adr` (short by default, complete on request)

## Reuse and UX

n/a — no UI. Notices are in Dutch and start with "let op:" or name the check, as now.

## Acceptance criteria

- **meting-stuurt/AC-1** — `pnpm reading-path` also measures the base: by default `git merge-base origin/main <gemeten ref>` (without `--ref`: `HEAD`), with `--basis <ref>` another one; `--ref` and `--basis` go together. The base is measured with the current code on the files of the base, read from git; `leespad` writes nothing. Facts sections that come from code (`gates`, `routes`, `permissies`, `foutcodes`) and the line `volgende` of `adr` come from the worktree on both sides and so drop out of the difference; only `specs`, `adr` and `fase` go through the reader. A scenario gets "let op" only for at least 1 KB growth against the base. A kind gets "let op" only if a unit newly rises above the target, or grows by at least 1 KB above it (lines: 5 lines); compared per unit by name. Target and threshold are shown without "let op" ("boven de drempel, gelijk aan de basis" or "was M"). `grensMeldingen` (85 % of a hard limit) stays as now. If the base cannot be measured, `leespad` says so in one line and measures without a comparison. Exit 0, except for an invalid `--ref` or `--basis`: exit 1, as now for `--ref`. Test: `test/rails/metrics-steer-reading-path.test.ts`
- **meting-stuurt/AC-2** — `pnpm metrics --trend` reports "let op: <maat> steeg" only if the average over the last ten, rounded to two decimals and compared in hundredths (`Math.round(x * 100)`), is at least 0.5 higher than over the ten before and, for a previous average above 0, also at least 25 % higher. No notice for previous 1.0 → last 1.2 and for 0.0 → 0.1; a notice for 1.0 → 1.5, 0.0 → 0.5 and 0.7 → 1.2. Test: `test/rails/metrics-steer.test.ts`
- **meting-stuurt/AC-3** — If `$GITHUB_STEP_SUMMARY` is set, `ratchet.mjs` (its notices) and `reading-path.mjs` (its output against the base) write to it themselves, also when the gate is red. The job `gate:fast` in `.github/workflows/ci.yml` runs `pnpm reading-path` in its own step with `if: always()`, without extra permissions. Changed by deliver/AC-9: the step with the trend in `.claude/skills/deliver/pull-request.md` also puts the "let op" lines of `pnpm reading-path` in the PR description; the skill has no `allowed-tools`. The role gate lets the reviewer read `--basis <ref>` with the same value check as `--ref` (`REVIEWER_READS` in `rails/hooks/lib/role-gate.mjs`). Test:
  `test/rails/metrics-steer.test.ts`
- **meting-stuurt/AC-4** — `pnpm reading-path` derives the `facts.mjs` calls per scenario from its files: every injection ``!`node scripts/kit/facts.mjs <secties>` `` and the first call between backticks `` `node scripts/kit/facts.mjs <secties> [--alle]` `` in a line that starts with "1. Begin met de feiten" (agent files) or "- Begin met taakrelevante feiten" (`AGENTS.md`); when such a step holds no call, the first call in the line `- Facts:` of the same file (shared-agents/AC-12). `hoofdstuk <n>` and a bare `facts.mjs …` do not count. The sections of all calls together count once; if one call has `--alle`, `--alle` applies to the whole. At the time of writing: `nieuwe-feature` `gates specs fase adr routes permissies foutcodes`, `lichte-fix` `gates specs fase routes permissies foutcodes`, `review` `gates specs fase`. `nieuwe-feature` also counts `.claude/rules/api.md`, `web.md` and `database.md` (an app feature). The output splits per scenario into files, facts output and path rules. If `facts.mjs` fails, that part is "onbekend" with a reason, never 0 bytes, and the comparison for that scenario lapses. Test case: every injection and every "Begin met de feiten" line in a scenario file yields at least one recognized call; a fixture with a call outside backticks fails. Test: `test/rails/metrics-steer-reading-path.test.ts`
- **meting-stuurt/AC-5** — `facts.mjs specs` shows only specs on `voorstel` and `goedgekeurd`, then one line with the count per other status and the pointer to `--alle` and `docs/specs/`. `facts.mjs adr` shows the ADRs on `voorgesteld` and the ten accepted ones with the highest number, then one line with the count of the rest and `--alle`. With `--alle` both show the complete list, as now. `facts.mjs fase` has no list any more (ADR 0134, [roadmap-removed](roadmap-removed.md) AC-1). `specs`, `adr` and `fase` become pure functions over a reader. `.claude/agents/architect.md` and `.claude/skills/spec/SKILL.md` say that looking up a fitting spec goes through `facts.mjs specs --alle` or `docs/specs/`, on demand, outside step 1. R-WORK-01, `architect.md` and the count line of `facts.mjs adr` also name `adr --alle` for finding a valid ADR outside the ten, not only for history. Test: `test/rails/metrics-steer.test.ts`, `test/scripts/facts.test.ts`
- **meting-stuurt/AC-6** — A test measures with a reader the reading-path of every scenario on the current files and on the same files plus 200 extra specs (100 `gebouwd`, 100 `vervallen`), and 150 extra accepted ADRs (the open items went with the roadmap, ADR 0134). The difference per scenario is at most 1 KB. Test: `test/rails/metrics-steer-reading-path.test.ts`
- **meting-stuurt/AC-7** — Withdrawn by ADR 0134 (point 5: closing a phase asks for no recalibration line any more). Was: `pnpm check:roadmap` determines per phase number the open items of the base and of the worktree. Open is a `- [ ]` item under `## Nu` or `## Volgende`; the phase comes from the first line through `faseVan` (exported, also used by `facts.mjs fase`). `faseVan` changes: "uit fase N" gives no phase, and `doorlopend` gives no phase and wins over a phase number; a bare `stuk X` stays phase 1. If a phase had at least one open item on the base and none in the worktree (ticked off, parked or moved), the check requires under the heading `### Fase <n>` (followed by a space or the end of the line; if it is missing, the PR may add it) in `docs/roadmap-archief.md` a new line that starts with `Herijking fase <n>:`, with an ISO date, `leespad` with at least one number in KB, and `trend`. If it is missing, the check fails with a message that names the phase and R-DOC-08. Items without a phase do not count. Without a base the check fails as now, locally and in CI.

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Base cannot be measured (no `origin/main` or merge-base) | `leespad`: one line, without a comparison, exit 0 | n/a |
| `facts.mjs` fails while measuring | That part "onbekend" with a reason; no comparison for that scenario | n/a |
| PR closes two phases at once | One recalibration line per phase | n/a |
| Item reopened after a recalibration | No new requirement until the phase closes again | n/a |

## Also affects

The files from the ACs, plus `docs/framework.md` (R-DOC-08, R-WORK-01). ADR 0064 and 0065 themselves stay unchanged; 0070 changes them. The build PR proposes target and threshold in `DOELEN` of `scripts/kit/reading-path.mjs` anew on the honest measurement.

## Out of scope

New measures in the trend; a PR comment by CI; shortening path rules or facts output; a mandatory phase on new roadmap items. `lichte-fix` counts no path rules and the reviewer's spec review also asks for `routes permissies foutcodes`: known undercounts.

## Test plan

Next to `test/rails/reading-budget.test.ts` and `test/rails/metrics-key-figures-reading-path.test.ts`: AC-1 in a temporary repo with and without a base (the base gives a number), with per-unit cases and the 1 KB limit; AC-2 table-driven with the five cases; AC-3 with a temporary `GITHUB_STEP_SUMMARY` file, as a text test on workflow and skill, and a table test in the role gate (`--basis origin/main` and `--basis <sha>` allowed; `--basis=<sha>` not, like `--ref=…`, and a value with `$`, `;` or a space not either); AC-4 against the real scenario files and a fixture; AC-5 against fixtures; AC-6 with pure functions and a reader; AC-7 in a temporary repo (ticking off, parking, moving; "uit fase N"; ongoing next to a phase number; heading missing; without a base).

## Open questions

- **OV-1 ✅ decided** — Notices appear in the summary of the CI job and in the PR description through `opleveren`, without a PR comment (ADR 0070 point 3).
- **OV-2 ✅ decided** — The trend requires 0.5 and 25 % (ADR 0070 point 2).
- **OV-3 ✅ decided** — A scenario gets "let op" for at least 1 KB growth against the base (owner's choice, 3 November 2026): the reading-path is already far above the target and now counts facts output, so without a minimum step every new spec reported again.
