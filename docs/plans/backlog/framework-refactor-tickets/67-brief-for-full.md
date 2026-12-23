# 67: A brief for full, a spec only for ultra

**What to build:** full work starts from a brief of at most 20 lines instead of a spec; its behavior lives in tests.

**Blocked by:** 65

**Lands:** the owner (`docs/framework.md`, `docs/specs/**`, `.claude/**`, `scripts/**`)

**Status:** built (ADR 0128), on main since 2026-12-23 (#1676, #1681); the owner lands the last PR, with the two checks

**Source:** D22; plan §4 stage F (last paragraph); lessons #1102, #1103, #1138, #1149, #1247 and #1553

- [x] The brief: goal, in and out of scope, done criteria each with its test, paths and existing tests that will break, open choices with
      the option taken. At most 20 lines. It is written before the build, goes to the `developer` in the handover (R-WORK-14) and opens the PR body
- [x] The `reviewer` still reads it before the build, in its short form: today every plan is reviewed first, and D22 does not drop that. Whether it
      earns its cost is a question for the owner after round 1
- [x] R-WORK-04, R-WORK-07, R-WORK-18 and `docs/dod.md` ask for a spec for every new feature today: each says after this what holds for full and what for ultra
- [x] When full work changes behavior that a living spec describes, the changed criterion is updated in that spec, so no spec becomes untrue. New
      behavior beside it needs no new criterion
- [x] `architect` writes only for ultra. The mini spec (R-WORK-18) becomes the brief; the existing mini specs stay
- [x] The build skills that say "only with an approved spec" say: an approved spec on ultra, the brief on full. `migratie` on new or existing user data and
      a new permission stay ultra, so they keep the spec
- [x] The brief has one line each for #1102 (name the existing tests with an exact list) and #1103 (name imports and the layer rule), as part of ticket 29
- [x] Two checks for the specs that remain: only a test file from the AC's own `Test:` field counts as coverage (#1247; instead of "only a test
      title", which would drop 136 of 1579 built ACs that are proven in another form; decided by the owner landing the PR), and a spec with tests
      in the same PR is approved (#1138).
      Own PR: they change scripts the role gate loads, so they need a spec change and the tester. The notice in `rails/hooks/lib/rolhek.mjs` that still
      names the mini spec goes along
- [x] #1553 and #1149 become one line for the reviewer. #1210, #1570 and #1128 are weighed here, each with an outcome in the PR:
      #1210 is the line "Living specs" of the brief, #1570 a line in the skill `spec`; #1128 stays open, because the heading it checks is itself
      a second record of what `feiten specs` shows (stage G)
- [x] The starter gets the same rule
- [x] Found while building: a brief lost the script proof that each criterion has a test. `pnpm check:brief` (spec brief-gate) gives it back in the PR
      and refuses a full PR without a brief or spec. A test that a later PR renames or removes shows as `test titles lost` in the review package
- [x] Found while building: a new feature reached the owner only because its spec is on an owner path. Until the plan card (68) exists the owner lands a full PR
      that adds or changes behavior (ADR 0128 point 6)

Not here: specs of built features leaving the shipped tree (candidate 7, stage G).
