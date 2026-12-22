# 03: Rule id on every refusal

**What to build:** every refusal of the role gate records a fixed rule id from a closed list, so friction can be counted
per rule without parsing free text.

**Blocked by:** None (can start immediately)

**Lands:** the owner (touches a floor file; small PR)

**Status:** done (#1528, `test/hooks/refusal-rule-id.test.ts`)

**Source:** D28, plan §4 step 2 and B10

- [ ] Each refusal event carries one rule id from a closed enum
- [ ] A test fails when a refusal has no id or an id outside the enum
- [ ] No refusal changes behaviour (existing role-gate tests green)
