---
name: spec
description: Write a spec for new features, pages, interactions, migrations, routes or permissions following docs/specs/_template.md. Reuse fitting specs; limited fixes need no new document (framework §8).
allowed-tools: Bash(node scripts/kit/feiten.mjs *)
---

# Writing a spec

When: a new feature, page, interaction, migration, route or permission (full workflow, framework §8); a light fix
gets no spec. Reuse a fitting existing feature spec; the facts below show only open specs, look up a
built one on request with `node scripts/kit/feiten.mjs specs --alle` or in `docs/specs/` (template: `docs/template/specs/`). An ADR is only needed at the
existing decision thresholds.

Who writes (ADR 0090): in an app the architect; in the template the main session, the architect on request; for
risk work the main session proposes it to the owner.
Spec and build go in one PR (ADR 0062): after the spec review (step 7) the tester writes the tests for risk work, otherwise the
developer first, and the developer continues building on the same branch; the owner's approval on the PR is the decision. In
an app critical work builds only once the spec with status `goedgekeurd` is on main (decision PR, R-WORK-05). The route changes
nothing about spec review or owner decision. Changing binding specs in substance follows the existing decision route. Of the rulebook you read only the affected chapters (`node scripts/kit/feiten.mjs hoofdstuk <n>`).

Facts now:

!`node scripts/kit/feiten.mjs specs routes permissies foutcodes`

Steps:
1. A resource with an owner per row: `pnpm new:resource <naam>` creates the skeleton `docs/specs/<naam>.md` (only the
   main session; as architect you copy it yourself, see `docs/gouden-pad.md`). Functional UI in the template (R-WORK-18,
   `scope: functionele-ui`) or short app work without a migration on existing rows, roles/RLS model or `security definer`:
   copy the mini spec `docs/specs/_mini.md`. Otherwise: copy `docs/specs/_template.md`. The target is
   `docs/specs/<naam>.md` (template: `docs/template/specs/<naam>.md`), with `status: goedgekeurd` (`voorstel` only for a deliberately parked proposal).
2. Every heading of the template stays and has content; a heading that does not apply gets "n/a — reason",
   never omit it (a missing or empty heading in a new or changed spec makes `pnpm ratchet` red, spec
   spec-koppen). Texts verbatim; acceptance criteria testable: every criterion ends with `Toets:` and the test file that
   names `<namespace>/AC-n`, with `(nieuw)` after it as long as it does not exist; the build PR removes `(nieuw)`, and a built
   AC with `(nieuw)`, a path that does not exist or a path that does not name the id makes `pnpm ratchet` red (ac-toets/AC-7). If the proof is
   only a CI result or a step in the PR, it is no criterion: put it in the Testplan (mini spec: the
   PR description). An AC without such a test is not built and a built AC that loses its test makes `pnpm ratchet` red (ADR 0104); a new or changed AC without a valid `Toets:`
   makes `pnpm ratchet` red at once (spec ac-toets).
3. "Kopieer de vorm van": per line an existing path from `docs/gouden-pad.md` (account management) and what you take over.
   "Hergebruik en UX": name the existing components (`node scripts/kit/feiten.mjs componenten`); a new component only with a reason.
4. "Routes en foutcodes": reuse existing codes from the facts; a new code gets a text. For every
   path parameter record the shape, contract schema and validation before an external call. Check the error order and pre-steps
   against "Padparameters en foutvolgorde" in `docs/gouden-pad.md`, including combined error cases.
5. Open decisions go in "Open vragen": `⚠ open` without a recommendation (blocks `goedgekeurd`), otherwise with `Aanbeveling:`. Fill in no assumption; ask the owner.
6. Closing check:
   - the paths in "Kopieer de vorm van" exist (`pnpm ratchet`);
   - route, permission, table and error code names are the same across the whole spec;
   - every path parameter has a shape and contract schema; invalid input reaches no external call;
   - a pre-step hides no role or MFA error; combined errors have an expected error code and test;
   - every acceptance criterion can fail and names after `Toets:` the test file that names its id (`pnpm ratchet`, ac-toets);
   - an AC with a prohibition or absence ("no", "without", "never") about the same output as another AC names the exception with the id of that AC, for example "no row of B, except A's own rows from AC-5" (lesson #1081);
   - every claim about existing behaviour the spec leans on (script, cage, hook, check) names `bestand:regel` and has been read against the code; a text or search pattern in an AC has been run on the current repo before the review, and the AC names the real hits (`bestand:regel`) as a recognized or allowed example (lesson #1005);
   - "Raakt ook" names the checks the spec touches: `check:migrations`, `check:secdef`, `test:db`/policies, `test/security/resources.ts`, a permission test per forbidden role;
   - a new module gets, before the tests, a stub with the final signatures, which the developer puts in place after the spec review: a test fails on an assertion, not on an import or type error (`.claude/agents/tester.md` point 4; lesson #677);
   - if the spec widens a refusal of the role gate: check it against R-ROLE-10 (do not strip further, except read forms) and the accepted false positives in R-ROLE-11, and name a clash in the question to the owner; every fallback in such a widening names a mechanism that really changes the behaviour, not a flag that is already on (lesson #956);
   - for an integration (skill `nieuwe-koppeling`): every trait built according to `node scripts/kit/feiten.mjs koppelingen`, every call with the six fields from "Koppeling", only the app ADR names the partner;
   - no `⚠ open` with `goedgekeurd`: resolve the question with the owner first, or give it an `Aanbeveling:`.
7. Have the reviewer check every spec in spec review mode (`.claude/agents/reviewer.md`), before building; the reviewer also checks whether the work is critical.
8. Commit the spec before the first code or test (agreement, ADR 0089 point 8; no longer a check). Critical work in an app: its own decision PR with only the spec, building in a following PR (R-WORK-05); in the template one PR. See `docs/operations/agent-doorloop.md`.
