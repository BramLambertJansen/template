---
name: spec
description: Write a spec for new features, pages, interactions, migrations, routes or permissions following docs/specs/_template.md. Reuse fitting specs; limited fixes need no new document (framework §8).
allowed-tools: Bash(node scripts/kit/feiten.mjs *)
---

# Writing a spec

When: a new feature, page, interaction, migration, route or permission (full and ultra, framework §8); lite work
gets no spec. Reuse a fitting existing feature spec; the facts below show only open specs, look up a
built one on request with `node scripts/kit/feiten.mjs specs --alle` or in `docs/specs/` (template: `docs/template/specs/`). An ADR is only needed at the
existing decision thresholds.

Who writes (ADR 0090): in an app the architect; in the template too, except the mini spec: the main session. The main session
first asks the owner the open decisions and hands the answers over.
Spec and build go in one PR (ADR 0062): after the spec review (step 7) the tester writes the tests on ultra, otherwise the
developer first, and the developer continues building on the same branch; the owner's approval on the PR is the decision. In
an app a path of R-WORK-05 is built only once the spec with status `goedgekeurd` is on main (decision PR, R-WORK-05). The route changes
nothing about spec review or owner decision. Changing binding specs in substance follows the existing decision route. Of the rulebook you read only the affected chapters (`node scripts/kit/feiten.mjs hoofdstuk <n>`).

Facts now:

!`node scripts/kit/feiten.mjs specs routes permissies foutcodes`

Steps:
1. A resource with an owner per row: `pnpm new:resource <naam>` creates the skeleton `docs/specs/<naam>.md` (only the
   main session; as architect you copy it yourself, see `docs/gouden-pad.md`). Functional UI in the template (R-WORK-18,
   `scope: functionele-ui`) or short app work without a migration on existing rows, roles/RLS model or `security definer`:
   copy the mini spec `docs/specs/_mini.md`. Otherwise: copy `docs/specs/_template.md`. The target is
   `docs/specs/<naam>.md` (template: `docs/template/specs/<naam>.md`), with `status: approved` (`proposed` only for a deliberately parked proposal).
2. Every heading of the template stays and has content; a heading that does not apply gets "n/a — reason",
   never omit it (a missing or empty heading in a new or changed spec makes `pnpm ratchet` red, spec
   spec-koppen). Quote texts verbatim. End each testable criterion with `Test:` and the file naming `<namespace>/AC-n`.
   Append `(new)` for a missing file. In the build PR, the developer leaves the spec unchanged (R-ROLE-01).
   The main session or architect verifies that the file names the AC ID and removes `(new)` from the spec (R-WORK-08).
   A test naming the ID makes the AC built. `pnpm ratchet` rejects a new or changed AC without a valid `Test:` and
   a built AC with `(new)`, a missing file, a missing ID or lost coverage (ac-toets/AC-7, ADR 0104).
   Put CI-only or PR-step evidence in the Test plan (mini spec: PR description).
3. "Copy the shape of": per line an existing path from `docs/gouden-pad.md` (account management) and what you take over.
   "Reuse and UX": name the existing components (`node scripts/kit/feiten.mjs componenten`); a new component only with a reason.
4. "Routes and error codes": reuse existing codes from the facts; a new code gets a text. For every
   path parameter record the shape, contract schema and validation before an external call. Check the error order and pre-steps
   against "Padparameters en foutvolgorde" in `docs/gouden-pad.md`, including combined error cases.
5. Open decisions go in "Open questions": `⚠ open` without a recommendation (blocks `approved`), otherwise with `Recommendation:`. Fill in no assumption; ask the owner.
6. Closing check:
   - verify "Copy the shape of" paths (`pnpm ratchet`) and consistent route, permission, table and error code names;
   - define each path parameter's shape and contract schema. Reject invalid input before external calls;
   - pre-steps preserve role and MFA errors. Test combined errors against the expected code;
   - each AC can fail. Its `Test:` file names its ID (`pnpm ratchet`, ac-toets);
   - flag any AC that expands a skill's `allowed-tools`. Claude Code auto mode can refuse this even with chat approval.
     Before building, confirm with the owner who can edit the frontmatter (lesson #1537);
   - an AC with a prohibition or absence ("no", "without", "never") about the same output as another AC names the exception with the id of that AC, for example "no row of B, except A's own rows from AC-5" (lesson #1081);
   - verify claims about scripts, cages, hooks and checks against code and cite `bestand:regel`. Before review, run
     each AC's text or search pattern on the repo. Cite actual hits (`bestand:regel`) in the AC as recognized or allowed examples (lesson #1005);
   - "Also affects" names the checks the spec touches: `check:migrations`, `check:secdef`, `test:db`/policies, `test/security/resources.ts`, a permission test per forbidden role;
   - after spec review, the developer stubs new modules with final signatures before tests so assertions can fail (`.claude/agents/tester.md` point 4, lesson #677);
   - if the spec widens a refusal of the role gate: check it against R-ROLE-10 (do not strip further, except read forms) and the accepted false positives in R-ROLE-11, and name a clash in the question to the owner; every fallback in such a widening names a mechanism that really changes the behaviour, not a flag that is already on (lesson #956);
   - for an integration (skill `nieuwe-koppeling`): every trait built according to `node scripts/kit/feiten.mjs koppelingen`, every call with the six fields from "Integration", only the app ADR names the partner;
   - no `⚠ open` with `approved`: resolve the question with the owner first, or give it a `Recommendation:`.
7. Have the reviewer check every spec in spec review mode (`.claude/agents/reviewer.md`), before building; the reviewer also checks whether the work is ultra or on a path of R-WORK-05.
8. Commit the spec before the first code or test (agreement, ADR 0089 point 8; no longer a check). A path of R-WORK-05 in an app: its own decision PR with only the spec, building in a following PR (R-WORK-05); in the template one PR. See `docs/operations/agent-doorloop.md`.
