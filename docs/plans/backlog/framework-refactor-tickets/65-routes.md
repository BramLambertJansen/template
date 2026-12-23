# 65: The routes lite, full and ultra

**What to build:** one set of three routes for app and factory work replaces light, full, risk work and critical work, in one
owner PR (D16).

**Blocked by:** None. It lands only after the small lite run of ticket 28, which measures the light route of today

**Lands:** the owner (`docs/framework.md`, `AGENTS.md`, `.claude/**`, `starter/**`)

**Status:** built (ADR 0126); the owner lands it after the small lite run

**Source:** D13, D16, D18, D48, P14; plan §10 (skill route table); cleanup candidate 15 (the route names only)

| | lite | full | ultra |
|---|---|---|---|
| When | at most today's light limit (R-WORK-03), no change to a floor file | everything between lite and ultra | risk work (the list of R-WORK-04), a change to a floor file or to what guards the work (D13) |
| Before the build | nothing written | plan (today the spec, after 67 the brief), read by the `reviewer` | challenge questions (68), spec and spec review |
| Tests | consultant, failing test first when behavior changes | `developer`, failing test first | `tester`, before the builder |
| Build | consultant | `developer` | `developer`, medium effort |
| Review | one fresh `reviewer` | `reviewer` | `reviewer` on the strongest model (today Opus, P8), and the skill `security-review` |
| Lands | by path | by path | the owner, always |

- [x] R-WORK-02 to R-WORK-05 and every rule that names light, full, risk work or critical work say the same as this table. The R-ids stay, so
      the specs that cite them stay true; a changed text goes through `docs/normen-vervallen.md`
- [x] The risk list of R-WORK-04 stays whole as the definition of ultra. The PR shows the old and new list side by side: no kind of work ends up on a
      route with less review, fewer tests or a lower landing right than today (P14).
      The one exception is the small text change of D48, named as such
- [x] D48: the work sets the route, the path sets who lands it. In a protected file only a small text change that alters no rule, decision, right or
      instruction (a typo, a link, clearer wording) may be lite. A change to what guards the work is ultra, also when it is only text: the role gate, hooks, settings,
      `.claude/gates.json`, workflows, floor files, the landing script, and rules about roles, review and rights in the rulebook, `AGENTS.md`, agent files and
      skills. A changed migration, a widened right, a weaker check or a changed decision in an ADR (A3, A4) is never lite
- [x] In doubt the higher route. The builder on full is named in one place, so the developer comparison (28) can change it there
- [x] On lite the consultant builds (D16). That loses one protection: the role gate refuses the `developer` existing tests and specs, and allows them to the main
      session (R-ROLE-01). Proposal, the owner decides by landing: on lite the `reviewer` treats every changed existing test or spec without a reason in the PR (R-TEST-02)
      as blocking, next to the `Signals` lines on removed assertions, skips and deleted tests. The `reviewer` stays fresh and separate (R-ROLE-05)
- [x] The same names in the agent files, the skills, `CLAUDE.md`, `docs/dod.md`, `docs/gouden-pad.md`, the review checklists, the PR template, the starter and
      `docs/glossary.md`; the starter keeps its own shorter text. Frozen records and specs of built features are not rewritten
- [x] D18: owner-facing text says consultant; code, the role gate and the rulebook keep "main session"
- [x] `docs/how-it-works.md` shows only the new routes; the tests that pin the old words follow, each with its reason in the PR
- [x] `AGENTS.md`, `CLAUDE.md` and the rulebook do not grow (`pnpm leespad` before and after)

Not here: the renames of skills and folders (F3 and stage H), the separate decision PR for critical work in an app (R-WORK-05, candidate 11: it stays
until the owner decides on it).
