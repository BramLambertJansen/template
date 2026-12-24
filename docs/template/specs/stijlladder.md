---
status: proposed # voorstel | goedgekeurd | vervallen — architect of hoofdsessie zet de status in het voorstel, de merge door de eigenaar is het besluit (ADR 0046); gebouwd volgt uit de AC-dekking (ADR 0104)
namespace: stijlladder
---

# Style ladder: an app finishes its own style, rung by rung

Third of three specs for "Designsystem → Appstyling" (owner decisions, 2026-11-15). The specs [app-thema](app-thema.md)
and [schillen](schillen.md) supply the means; this spec fixes in which order an agent uses them, who decides, what is
recorded and which check guards that. Builds on the spec [ontwerp-overnemen](ontwerp-overnemen.md) (built).

Trigger: the strict base (the rail that forbids loose styling in `features/` and `routes/`) stays, but every app must be
able to look truly unique, without waiting on the template for every wish and without agents letting style sprawl.

Touches agent instructions, a skill and a gate: protected paths, each with owner approval (R-REPO-03).

## Goal

An agent that styles a screen or a supplied design demonstrably chooses the lowest rung that suffices, finishes the work
in the app itself, and records every step above the free rungs, so that reusable style ends up in variables, components and
layouts and an exception is a deliberate choice.

## Roles and who sees what

| Who | Does |
|---|---|
| owner | says what he likes or supplies a design; approves rungs 5 and 6; decides nothing on a difference between design and accessibility, because accessibility wins |
| agent that works out the style (the role that runs the skill `ontwerp-overnemen`, OV-1) | invites, chooses the rung, decides itself on rungs 1 to 4, proposes rungs 5 and 6 with a reason |
| developer | builds on the chosen rung; may not take a higher rung than the register allows |
| reviewer | checks whether a lower rung would have sufficed and whether the register matches the diff |

## Data changes (with grants)

n/a — no table or migration; the style register is a repo file (`docs/ontwerp/register.md`), see Reuse and UX.

## Routes and error codes

n/a — no API route.

## Integration

n/a — no external service.

## The ladder

Try the lowest rung first; go up only when it demonstrably does not suffice.

| Rung | Means | Place | Who decides | Record |
|---|---|---|---|---|
| 1 | semantic token | `src/web/styles/theme.css` | agent | mapping document |
| 2 | component token (spec app-thema) | `src/web/styles/theme.css` | agent | mapping document |
| 3 | choose an existing variant, prop or layout component of the kit | `features/` | agent | nothing |
| 4 | new variant in an existing recipe, derived and not forked (R-UI-02) | `src/web/ui/` | agent | style register |
| 5 | own component or own shell/layout, built from kit parts and tokens | `src/web/ui/` | owner | style register, with approval |
| 6 | exception: a part that cannot be built from kit parts | `src/web/ui/` | owner | style register, with approval and the reason why 1 to 5 do not suffice |

On every rung the rails apply in full: no color, typography or arbitrary values in `features/` and `routes/`; the kit rail
from the spec app-thema in `src/web/ui/`; contrast, 44 px, the focus ring and axe. Rung 6 is an exception to "from kit parts",
never to accessibility or to the rails. Core stays closed in an app (R-ARCH-07): no rung changes `src/core`.

## Reuse and UX

- **Style register**: `docs/ontwerp/register.md` in the app, one table with one row per part on rung 4, 5 or 6:

  | Onderdeel | Trede | Reden dat een lagere trede niet volstond | Besluit | Generiek |
  |---|---|---|---|---|
  | `src/web/ui/<bestand>.tsx` | 4, 5 or 6 | one sentence | rung 4: "agent"; rungs 5 and 6: PR number or date of the owner's approval | "nee", or the number of the lesson |

  The template supplies the template file with an empty table; the existing app components of the template (`Section`, `TokenSwatch`,
  `TypeSample`) are in it as rung 5 with decision "template".
- **Check** `pnpm check:stijl` (in `gate:fast`): every file in `src/web/ui/` that exports a component has exactly one
  row; every row points to an existing file; rungs 5 and 6 have a decision that is not "agent"; a row with "Generiek"
  other than "nee" names a number. The number of rows on rung 6 is in the ratchet baseline: an increase is a gate change
  (R-CI-02).
- **An app finishes itself.** If something does not fit on rungs 1 to 3, the app builds rung 4 or higher in its own
  `src/web/ui/` and does not wait for the template. A lesson to the template (`node scripts/kit/leerpunt.mjs`) only when the
  need is generic: a second app would need the same. The column "Generiek" records that weighing.
- **Supplied design.** Designs come in as an export in `designs/` (no integration with a design tool). The agent
  works the design out as far as possible; everything that recurs in more than one place becomes a token, a variant, a component
  or a layout and not repeated styling. The mapping document (`docs/ontwerp/<bron>.md`) gets two extra sections:
  "Ladder" (per part of the design the chosen rung) and "Afwijkingen van het ontwerp".
- **Accessibility wins over the design.** If a design does not meet the contrast, the touch target or the focus ring, the
  agent approaches it as closely as possible within the requirement and reports the difference in "Afwijkingen van het ontwerp" (what the design asked,
  what was built, which requirement). There is no approval that sets the requirement aside.
- **Inviting.** The agent actively asks the owner for style input, at two moments and no more often:
  1. at the first feature spec of an app: the offer of a style PR before the first feature. Offered, not mandatory;
  2. after that only at the first screen of a new kind (list, detail, form, dashboard, steps, empty start screen,
     or a kind the app adds itself).

  The answer is in `docs/ontwerp/stijl.md` (template file in the template): whether the style PR was accepted, declined or done,
  the supplied references, and per screen kind whether the question has been asked. What is there, the agent does not ask again.
- **All visible text verbatim** (questions to the owner, in the skill):

  | Moment | Text |
  |---|---|
  | Offer of a style PR | "Wil je eerst de stijl van de app vastleggen, vóór het eerste scherm? Je kunt een website delen die je mooi vindt en zeggen wat je eraan mooi vindt, een screenshot sturen van de stijl die je zoekt, of een ontwerp aanleveren. Sla je dit over, dan begin ik met de standaardstijl en kun je later altijd bijsturen." |
  | First screen of a new kind | "Dit is het eerste scherm van de soort '{soort}'. Heb je een voorbeeld van hoe zo'n scherm eruit moet zien, of zal ik de stijl van de rest van de app volgen?" |
  | Proposal for rung 5 or 6 | "Voor '{onderdeel}' volstaat geen bestaand component. Voorstel: {voorstel}. Lagere treden die ik heb geprobeerd: {treden en waarom niet}. Akkoord?" |

- **Existing parts**: the skill `ontwerp-overnemen`, `docs/ontwerp/_template.md`, `scripts/kit/ontwerp-meten.mjs`,
  `scripts/kit/leerpunt.mjs`, `node scripts/kit/feiten.mjs tokens componenten`. New: the register, `stijl.md` and the check.
- **States, focus and keyboard**: no screen; this spec supplies a way of working, documents and a check.

## Copy the shape of

- `scripts/kit/check-koppelingsvorm.mjs` — a check that enforces a fixed form per part and names the file.
- `scripts/kit/catalogus.mjs` — find the exports of `src/web/ui` via the source, not with a regex (R-CODE-01).
- `scripts/kit/ratchet.mjs` — a count that may not rise without a gate change.
- `docs/ontwerp/_template.md` — the mapping document that gets two extra sections.
- `test/rails/catalogus.test.ts` — table tests with failing fixtures for a check on the kit.

## Acceptance criteria

- **stijlladder/AC-1** — Given a file in `src/web/ui/` that exports a component without a row in
  `docs/ontwerp/register.md`, or a row without an existing file, or two rows for one file, then `pnpm check:stijl` fails
  and names the path. Test: `test/rails/check-stijl.test.ts` (new)
- **stijlladder/AC-2** — Given a row on rung 5 or 6 with decision "agent" or without a decision, or a row on rung 6 without
  a reason, then the check fails. Test: `test/rails/check-stijl.test.ts` (new)
- **stijlladder/AC-3** — Given a row with a rung outside 4, 5 and 6, or "Generiek" that is neither "nee" nor a number, then
  the check fails. Test: `test/rails/check-stijl.test.ts` (new)
- **stijlladder/AC-4** — Given more rows on rung 6 than the baseline, then `pnpm ratchet` fails; fewer than the baseline fails
  until `pnpm ratchet:update`. Test: `test/rails/check-stijl.test.ts` (new)
- **stijlladder/AC-5** — Given the template itself, then `pnpm check:stijl` passes: every component in `src/web/ui/` has a row. Test: `test/rails/check-stijl.test.ts` (new)
- **stijlladder/AC-6** — Given `docs/ontwerp/_template.md`, then it has the sections "Ladder" and "Afwijkingen van het
  ontwerp" with their column headers, and `docs/ontwerp/stijl.md` the sections "Stijl-PR", "Referenties" and "Schermsoorten". Test: `test/docs/ontwerp-sjablonen.test.ts` (new)
- **stijlladder/AC-7** — Given the skill `ontwerp-overnemen`, then it names the six rungs in order, who decides per rung,
  the two invitation moments, `docs/ontwerp/stijl.md`, the register and the rule that accessibility wins (structure test:
  headings, paths and rung numbers, no whole sentences, R-TEST-02). Test: `test/docs/ontwerp-skill.test.ts` (new)
- **stijlladder/AC-8** — Given a mapping document of a supplied design with a row in "Afwijkingen van het ontwerp",
  then that row has the three fields (asked, built, requirement); a row without a requirement makes `check-docs` fail. Test: `test/rails/check-docs-ontwerp.test.ts` (new)
- **stijlladder/AC-9** — Given `docs/ontwerp/stijl.md` in which the style PR is recorded as declined, then no check and no
  gate fails on it: the offer is not mandatory. Test: `test/rails/check-stijl.test.ts` (new)

## Edge cases

| Situation | Behaviour |
|---|---|
| A variant (rung 4) later turns out to be needed in two apps | lesson to the template; the app keeps its variant until the template update supplies it, after that the row is dropped |
| An own component is deleted | the row disappears in the same PR, otherwise the check fails |
| The design uses a typeface without a licence for self-hosting | do not adopt; in "Deliberately left out" with the reason (spec semantische-tokens) |
| The owner supplies a new design in the middle of a project | mode "bestaande stijl plus referentie" of the skill; the register stays, rows change only when the part changes |
| An agent without the skill (other runtime) | the check and the rails apply in CI; the invitation is only an instruction (R-WORK-23) |
| A part fits on rung 3 but the agent builds rung 4 | the check does not see that; the reviewer checks it (checklist) |

## Also affects

- `.claude/skills/ontwerp-overnemen/SKILL.md`, `.claude/skills/nieuw-component/SKILL.md`, `.claude/skills/nieuw-scherm/SKILL.md`,
  `.claude/agents/architect.md` (the offer at the first feature spec), `.claude/agents/reviewer.md` and
  `docs/operations/review-checklists.md` ("had een lagere trede volstaan?"): protected paths.
- `scripts/kit/gates.mjs` (new check in `gate:fast`) and `.kit/baseline.json` (count of rung 6): gate paths.
- `docs/framework.md` §7: R-UI-03 refers to the ladder instead of "stop en stel variant voor"; a new rule records
  who decides per rung. `docs/gouden-pad.md`, `docs/ui-ux-patterns.md`, `docs/nieuwe-app.md` (the opening assignment names
  the offer of the style PR).
- The spec ontwerp-overnemen: the mapping document gets two sections via a spec change.
- Reading load of the agent: `pnpm leespad` shows the growth in the PR (skill `opleveren`, step 8).

## Out of scope

- The means themselves: component tokens and themes (spec app-thema), shells and the frame (spec schillen).
- An automatic check whether a lower rung would have sufficed; that stays review.
- An integration with a design tool; a component library in a design tool.
- A separate agent role for UI (OV-1).

## Test plan

- Table tests for `check:stijl` with failing fixtures per rule (R-PRIN-04), and the template itself as the passing case.
- Structure tests on the skill and the template files.
- The table of `pnpm meting --pr-tabel --branch <naam>` and `pnpm leespad` in the PR; the first app that uses the ladder
  supplies the practical result as a lesson.
- `pnpm gate:fast` and `pnpm ratchet` green; result in the PR.

## Open questions

A question without a recommendation (the owner chooses) blocks `goedgekeurd`; a question with a recommendation may stay. `check-docs` counts every line in this section with the warning sign and "open" (also with U+FE0F or a capital, also without a bullet).

- **OV-1** — A separate agent role for UI next to architect, developer, reviewer, tester and docs. Recommendation: no; strengthen the skill
  `ontwerp-overnemen` and let the architect make the offer. A sixth role costs handover and reading load, and the
  ladder works without it too.
- **OV-2 ✅ decided** — The agent decides on the lower rungs; only own components and layouts ask the owner (2026-11-15).
- **OV-3 ✅ decided** — Accessibility wins over a supplied design: approach it and report the difference (2026-11-15).
- **OV-4 ✅ decided** — The style PR before the first feature is offered and is not mandatory; after that the agent invites only
  at the first screen of a new kind (2026-11-15).
- **OV-5 ✅ decided** — A lesson to the template only for a generic need; an app finishes itself (2026-11-15).
- **OV-6 ✅ decided** — Designs come in as an export; no direct integration with a design tool (2026-11-15).
- **OV-7** — Does a new variant in an existing recipe (rung 4) fall under "agent decides". Recommendation: yes; the decision of
  2026-11-15 names only own components and layouts as owner work, and the register makes every variant visible.
- **OV-8** — The fixed list of screen kinds for the second invitation. Recommendation: list, detail, form, dashboard, steps
  and empty start screen, extendable per app in `docs/ontwerp/stijl.md`.
