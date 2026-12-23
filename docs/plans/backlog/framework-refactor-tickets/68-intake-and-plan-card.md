# 68: Intake with the plan card

**What to build:** a skill `intake` that turns a request into a clear instruction, asks every missing decision up front, and ends with a plan card
the owner understands. After that the work runs without questions.

**Blocked by:** 64, 66 and 67

**Lands:** the owner (`.claude/**`, `docs/framework.md`, `AGENTS.md`, `starter/**`)

**Status:** built (spec `intake`), the owner lands it

**Source:** D16 (challenge questions), D42, D43, vision V1 and V10; `../skills-plugin.md` §3 (sources of the skill)

**The skill**

- [x] Provisional route first; it sets how many questions follow. lite: none, unless something that matters is missing
- [x] It looks up facts itself and asks only decisions, each with a recommendation, one round where possible
- [x] It rewrites a vague request into goal, context, scope, constraints and done criteria, and names the assumptions it made. On request it
      returns only that instruction, without a plan card (D43)
- [x] ultra adds the challenge questions: what can go wrong, who could abuse it, how do we undo it, and is there a smaller way
- [x] The final route comes from the script of ticket 66 plus the risk list. The owner may go higher, never below the minimum

**The plan card (D42)**

- [x] The lines say: what, why it matters, what you will see, what we leave out, what to watch (on ultra: what can go wrong). If the agent does not know why it
      matters, it asks
- [x] At most five short lines in the user's language and the agent's own words, without jargon, plus one line with the route and its reason. lite: two lines and the
      route, and the agent goes on. full and ultra: it waits for a yes
- [x] After the yes the agent comes back only when the plan changes or a stop rule applies (R-WORK-20).
      A route that goes up to full or ultra gets a new card and, with the owner present, a new yes
- [x] Unattended run (owner, 23 December 2026): a complete assignment to run without the owner is the yes. Complete means goal, scope and done
      criteria; if one is missing, the run asks before it starts. The card goes in the PR
- [x] When the route goes up in such a run, the new card goes in the PR and the work goes on along the heavier route. The steps that route
      asks before the build are done first, also when code already exists: on ultra the spec, its review and the tests of the `tester`. Work outside the assignment stops
      the run. The stop rules and landing rights stay as they are

**Rules and proof**

- [ ] With the yes on the card, decide with the owner whether full work that adds or changes behavior still waits for the owner's merge (ADR 0128 point 6)
- [x] R-WORK-21 and its copy in `AGENTS.md` name the card as the one exception to "no confirmation for allowed work"; R-WORK-02 lets the user
      raise the route
- [x] Step 0 of `spec` points to `intake`. The starter gets the skill too
- [x] Written down first, then tried in a fresh session, with and without the skill: a vague idea, a small clear fix, an ultra request, an unattended assignment, and one whose
      route goes up. Pass: the right route, no question whose answer is in the repo, no missing decision found later, a card within its limits
- [x] The description is as short as it can be: `Min ctx` before and after in the PR
- [x] Source and licence of what is borrowed stand in the skill (D32, D41)

Not here: the eval against the original skills (D32) and the move to the `core` plugin come in F3, which builds the eval harness first. The intake council also moves to F3
(`../skills-plugin.md` §8), where it is measured before it runs by default.
