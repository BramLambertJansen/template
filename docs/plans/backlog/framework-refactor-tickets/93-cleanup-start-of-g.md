# 93: Cleanup at the start of stage G

**What to build:** what no longer earns its place goes: tests that only state a removal, dead links and unused parts. What
stays has a written reason, so nobody weighs it again without a new fact.

**Blocked by:** none

**Lands:** the owner

**Status:** done; the single cases below go with their file (#1960), unused skills are counted after the first real app (#1942)

**Source:** §9 candidates 7 to 10, 18 and 19; D44 (nothing is dropped without the owner)

- [x] Candidate 10, whole files: the test files that only state that something is gone are deleted or cut to the behaviour that stays,
      and ADR 0100 (points 4 and 5) records that a finished removal gets no criterion and no lasting test. What such a test
      also protected moved to a test that names it
- [ ] Candidate 10, single cases in files that also guard behaviour, among others gebouwd-zonder-nummer/AC-10 and AC-11,
      agent-samenvoegen/AC-6, github-route/AC-14, cloud-pr-route/AC-3, nieuwe-app-script/AC-15 and reviewer-signals/AC-5. They go
      when their file changes for another reason, with the criterion rewritten under ADR 0100, after a look per case at what it
      also guards. Of gebouwd-zonder-nummer/AC-27 only the first two cases state a removal: the ones on the status line and
      the marker stay, because english-conversion-docs/AC-3 rests on them
- [x] Candidate 7, specs of built features: they stay in `docs/template/specs/`. They do not ship to the starter, and tests,
      other specs and ADRs cite about 157 of them by criterion. Taking them out would break those links and save no reading,
      because an agent opens a spec only by name
- [x] Candidate 18, duplicate workflow blocks: done with the spec `workflow-shared-steps` (#1841)
- [x] Candidate 18, the superfluous `.gitkeep` files in `.claude/agents`, `.claude/hooks` and `.claude/skills`: gone, with the
      owner's yes of 27 December 2026
- [x] The role "docs" in `.claude/gates.json`, `rails/hooks/` and their tests (spec `shared-agents`, AC-13 and AC-14)

## For the owner

The owner decided on 29 December 2026 to keep both (D55).

- [x] Candidate 8, the R-id ledger (R-DOC-07): stays. It was used on 20 and 23 December 2026, and it is
      what shows where a rule went that disappears from a binding document
- [x] Candidate 9, the same rule in more than one place: stays. The 61 rules in `.claude/rules/` repeat the
      rulebook on purpose, so that an agent reads them next to the files they are about, and `check-docs` (rule 10, R-DOC-03)
      turns red when the two differ; no difference was found

## Look again after the first real app

- [ ] Candidate 19, unused skills and agents (#1942). Nothing goes now: every skill but `security-review` and `spec` dates from
      23 or 24 December 2026. In the retros since then `intake`, `deliver`, `spec`, `security-review`, `debug`, `tdd`, `council` and
      `skill-sharpen` are named. The rest is for building an app (`migration`, the `new-*` skills, `adopt-design`) or for a moment
      that has not come yet, and a retro names a skill only when there is something to say. Count again after the first real app
