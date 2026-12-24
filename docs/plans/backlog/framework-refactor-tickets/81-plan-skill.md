# 81: Skill `plan`: cut large work into pieces

**What to build:** work that does not fit in one PR becomes a list of pieces with their order, each useful on its own. One PR keeps its brief or spec.

**Blocked by:** 74

**Lands:** the owner (`.claude/**`, `starter/**`)

**Status:** built, the owner lands it

**Source:** `../skills-plugin.md` §3; superpowers `writing-plans`; supermatt `to-spec`, `to-tickets`, `wayfinder`; the form of this folder

- [x] `intake` calls it when the answer is more than one PR; it never starts for a single PR
- [x] Per piece: what the user gets, what blocks it, done criteria, route and who lands it. Thin slices through all layers, not one layer at a time
- [x] Open decisions stand on top, each with a recommendation. What is not known yet is named, not filled in
- [ ] The pieces are filed as issues (D37), or in a file when the owner asks. In an app done; in the template the list goes in a file: ADR 0120 lets an agent write to GitHub only through a kit script, and that script comes with the move to issues (stage H)
- [ ] Tried as in ticket 74: one large idea, one that turns out to be a single PR, and one with a missing decision
