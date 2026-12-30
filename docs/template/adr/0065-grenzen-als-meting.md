# 0065 — Hard limits only on what every session loads

Status: accepted

Revised: 2026-11-03 (#469): changed by [0067](0067-krimp-op-normen.md) point 6; [0070](0070-meting-die-stuurt.md)
points 2 and 4
Revised: 2026-11-16 (#744): shortened to what still applies; the point numbers are unchanged, the old text is in git
Revised: 2026-11-17 (#772): point 4, the trend no longer counts findings of an external review service (owner decision)
Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision
Revised: 2026-12-28: by [0134](0134-issues-instead-of-the-roadmap.md): point 5: closing a phase asks for no recalibration any more; the notices of `pnpm leespad` and the trend stay

Revises [0064](0064-leesbudget-per-laag.md) points 1 and 3 and [0063](0063-compacte-kennisbasis-en-lichtere-werkstraat.md) point 3.
Worked out in: spec [leesbudget](../specs/leesbudget.md).

## Context

0064 kept hard limits on a chapter of the rulebook (12 KB), a new spec (10 KB) and a new ADR (6 KB). On the day
of the merge they were already full: 26 of the 28 specs are larger than 10 KB (real features 30 to 52 KB), §8 was at 90 % and after the
restoration of lost norms (#417) above it. A hard limit on such units forces artificial cutting. That saves no
reading: `pnpm leespad` and `feiten.mjs hoofdstuk 8` simply read §8a along, and a spec in four parts costs four reviews. When
shortening to a ceiling earlier, moreover, 27 norms dropped out unnoticed (#417). Recalibrating "at every release" never fires: the
template has no releases. Owner decision 2026-11-02: only `AGENTS.md` and `CLAUDE.md` stay hard.

## Decision

1. **Hard and red only what every session loads in full:** `AGENTS.md` ≤ 9 KB and 100 lines, `CLAUDE.md` ≤ 50 lines. Over the
   limit: first move to a lower layer (type, check, golden path, rules); if that does not work without loss, raise it as a
   gate change with the reason in the PR and owner approval. From 85 % `check-docs` reports it, without a red check.
2. **Everything else is metrics, never red:** a chapter of the rulebook, the total of the rulebook, a spec, an ADR,
   rules, skills and operations docs. `pnpm leespad` shows them against their target value, with "let op" above it. The
   budget entries for these units disappear from `.kit/baseline.json`.
3. **Split only on content.** A unit is split if a part can be read on its own, with the reason in the PR; never
   to get under a number. Growing by adding units (§13, §8a, a rule) stays possible; the anchors §1–§12
   stay. One place per norm and lowest layer first (0064 point 3) still apply.
4. **Steer on what is read and on quality.** The reading path per scenario (0064 point 1) is
   the measure for reading costs. `pnpm meting --trend` reports "let op" if review rounds or CI red over the
   last ten merged PRs are higher than over the ten before; the main session mentions that in `opleveren` and the owner decides.
5. **Recalibrate per roadmap phase.** When closing a phase in `docs/roadmap.md` the main session runs `pnpm leespad` and
   `pnpm meting --trend` and proposes new target values in the PR that closes the phase.
6. *(withdrawn, see 0067)*

Unchanged: 0064 point 2 (reading per chapter), 4 (ratchet on existing excesses of `AGENTS.md`), 5 (role gate), 6
(text tests) and 7 (scalability).

## Alternatives

- **Keep 0064:** the next large feature must come in parts, and §8 must be split right away without reading gain.
- **Make the chapter limit hard too:** §8 grows fastest and is split after every new working agreement; the reader reads just as much.
- **Raise the limits:** does not solve the next full ceiling.

## Consequences

- `check-docs` gives for chapter, rulebook, spec and ADR no violation any more but a notice; all spec and ADR entries
  disappear from the baseline. `pnpm leespad` becomes the place where the metrics are.
