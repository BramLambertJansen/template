# 0128 — A brief for full work, a spec only for ultra

Status: accepted

Revised: 2026-12-23: by [0126](0126-three-work-routes.md) point 6: point 6 no longer ends when the plan card exists (ticket 68, spec intake)

Revised: 2026-12-23: the moments that waited for measurement round 1 move to the end of the refactor, because there are no rounds any more (plan D52)

Revised: 2026-12-24: by [0129](0129-land-own-skills.md), points 1 and 6: for a text change of nine skills the spec land-own-skills takes the place of the brief, and the main session lands it

Threshold: A3 (fewer checks before and after the build on full) and A4 (changes [0056](0056-functionele-ui-in-een-pr.md),
[0062](0062-spec-en-bouw-in-een-pr.md), [0090](0090-lichtere-werkstraat.md) and [0126](0126-three-work-routes.md)). Decision D22 of the
owner in the plan `framework-refactor`, 18 December 2026; ticket 67. The kit component in point 3 and points 5 and 6 are
a proposal: the owner decides on them by landing.

## Context

Every new feature gets a spec: written by the `architect`, reviewed, kept forever. For ordinary features that is a second record beside
the tests, and it goes stale. The owner's bar (23 December 2026): the result may not get worse, also in larger apps. So the
question is what a spec protects on full, and what must take that over.

## Decision

1. **Full starts from a brief of at most 20 lines**, ultra from a spec. The form and its rules are in one place, the skill `spec`. The main
   session writes it before the build. It is the handover to the `developer` and stands under `## Spec` in the PR; it is no file in the repo.
2. **The brief holds what a spec protected.**

   | A spec protects against | On full this holds it |
   |---|---|
   | Building the wrong thing | Goal, out of scope, choices taken; an owner decision is still asked first (R-WORK-20) |
   | A forgotten error, empty state, role or limit | The fixed list of cases that "Done when" walks through |
   | A criterion without a test | Each line names its test; `pnpm check:brief` refuses a line without a live test of that title, the reviewer judges what the test proves |
   | Behavior nobody can find later | The test title says the criterion, so the tests are the record |
   | A test that breaks only in CI (#1102) | The line "Tests that change", with the search that was done |
   | A layer rule that stops the build halfway (#1103) | The line "Layers" |
   | A stale screen or a forgotten place elsewhere | The line "Also affects", with the search that was done |
   | A living spec that becomes untrue (#1210) | The line "Living specs"; the changed criterion is updated there in the same PR |
   | A design flaw found after the build | The reviewer reads the brief before the build |

3. **Too big for a brief means split, or a spec.** A criterion is never dropped to fit 20 lines. A mechanism other features build on gets a spec,
   also on full; a new component in `src/core/web/ui` is one, because every app builds on the kit. This keeps the living record where a larger app needs one.
4. **The architect writes only specs and ADRs.** New work on existing components in the template uses the brief instead of the mini spec. Existing
   specs and mini specs stay living and keep their coverage checks; the mini form stays for short ultra work in an app.
5. **The reviewer still reads every brief before the build**, in a short form. Whether that earns its cost is a question for the end of the refactor (ticket 28).
6. **The owner still lands new behavior on full.** Today a new feature reaches the owner because its spec is on an owner path. Without that
   file the main session could land it alone. The yes on the plan card is about the plan, not the result, so a full PR that adds or changes
   behavior is landed by the owner. Looked at again at the end of the refactor (ticket 28). `pnpm pr:merge` does not see this; it is an agreement.

## Alternatives

- **Keep the spec on full:** safest for the record, but the tests already hold the behavior and the second record goes stale.
- **A brief file in the repo:** a new kind of document that ages like a spec, without its checks.
- **No review before the build:** cheaper, but it removes the only independent check on the design.

## Consequences

- `pnpm check:brief` (spec brief-gate) proves in the PR that each criterion has a test, as the AC coverage does for a spec.
- After landing the `Signals` line `test titles lost` names every test a later PR renames, removes or switches off (signals/AC-14). Accepted risk: it
  asks an answer of the reviewer and is not red, and when the owner lands on GitHub no script checks that answer.
- `pnpm check:brief` refuses a PR with `Route: full` that has neither a brief nor a spec (brief-gate/AC-11). The starter ships neither check: there
  the reviewer alone checks the lines.
- Accepted risk: no earlier commit shows that the brief came before the build, or that a line changed later. A change after the review stands in
  the brief with old and new, and the reviewer reads it again.
- The form was tried on two existing specs (`stappenformulier`, `lijstpagina`). It first missed kept input, focus, Back and reload, late answers
  and the places elsewhere; the rules now ask for those. Both specs are too big for one brief: such work is split or keeps a spec.
- Accepted risk: the design on full has no separate writer with a clean context; the review before the build is the only second look.
- The retros of real full PRs show review rounds and blocking findings; more of them than before means the brief is too thin.
