---
name: spec
description: Write the brief (full) or the spec (ultra) before building a new feature, page, interaction, migration, route or permission. Reuse fitting specs; limited fixes need no document (framework §8).
allowed-tools: Bash(node scripts/kit/facts.mjs *)
---

# Writing a brief or a spec

All full work starts from a **brief**, ultra work (every new or widened permission too) from a **spec** (framework §8); lite
work gets neither. In doubt the higher route.

Before this comes the skill `intake`; a subagent skips it. The main session comes here after the yes on the plan card (an unattended assignment can be that yes) or, on full only, with a ready ticket whose card it sent with a message tool. Neither: go back to `intake` first.

Facts now:

!`node scripts/kit/facts.mjs specs routes permissions error-codes`

## Brief (full)

The main session writes it before the build, at most 20 lines, one statement per line. It is no file in the repo: it goes under `## Spec` in
the PR body file you start now, whole into the handover to the `developer` (R-WORK-14), and first to the `reviewer`.

```text
Goal: <who can do what, and why it matters>
Out of scope: <what a reader could expect and does not get>
Done when:
- <situation, action, result> — `<test file>` (new)
Paths: start from <3 to 5 files, and the shape to copy>; may change <files or folders>
Tests that change: <existing test and why>, or none; searched <pattern>
Layers: <new import between zones or to the database, and the rule that allows it>, or none
Also affects: <other queries to invalidate, screens, generator, catalog, user docs, checks>, or none; searched <pattern>
Living specs: <namespace/AC-n and its new text>, or none; searched <test files, names>
Choices: <question: option taken, why>, or none
```

Rules, for the writer and the reviewer:
- "Done when" walks through: the normal case, every error with its code, invalid path parameters and combined errors ("Path parameters and error order" in
  `docs/golden-path.md`), nothing found, a role that may not, a row of someone else, limits, and on a screen loading, empty, error, busy, keyboard and new
  text verbatim. What applies gets a line that can fail; two code paths are two lines (lesson #1553). Each line is one `- ` item with its own test, and the test title is the criterion, literally (a prefix `<name>: ` may stand before it): on full the tests are the only record, and `pnpm check:brief` compares them.
- "Done when" also asks, for each action: what happens to what the user entered, where the focus goes, and what Back, reload, a second click, a late answer or data that
  changed meanwhile does. User text that reaches a query pattern, file, link or other program gets a line of its own; when it can inject, the work is ultra.
- A line that refuses something names the whole class or what alone is allowed, as in step 6. If it also stops harmless input, ask the owner before the build. The comparison with another program is a "Done when" line of its own.
- "Also affects": every place that shows or uses the same data or list, found by a search, not from memory. In a larger app this line matters most.
- A change of behavior on a screen has at least one "Done when" line whose test is in `e2e/`, so the browser test is there before the review.
- "Tests that change": search for tests that expect the exact list, text or output you extend, unit and e2e (lesson #1102).
- "Layers": name the imports of each new module and check them against the layer rules in `AGENTS.md` and `.dependency-cruiser.mjs` (lesson #1103).
- "Living specs": search the specs for the behavior and for every test file that changes (`git grep -n -F -e '<test file>' -- docs/specs docs/template/specs`).
  A criterion that becomes untrue is updated in this PR by the main session; new behavior beside it needs no new criterion (lesson #1210).
- An action that changes data: "Choices" says that it is logged (`ctx.audit`), or that it is not.
- Reuse existing components and error codes; a new one only with a reason under "Choices".
- On a screen the table of parts (`### Parts`, skill `design`) stands below the brief and does not count for its lines; a new part names the nearest component and its lack there, and the reviewer checks that by a search.
- A missing owner decision is no choice: ask it first (R-WORK-20).
- Does not fit: split the work, each part with its own brief, or write a spec. Never drop a criterion to fit. A mechanism that other features
  build on gets a spec, also on full; so does a new component in `src/core/web/ui`.
- A line that changes after the review goes under "Choices" with its old and new text, and the reviewer reads it again.
- Work of the ultra list (R-WORK-04) in it, also when it shows up during the build: stop, go to ultra, write the spec from the brief.

## Spec (ultra)

Reuse a fitting existing feature spec; the facts above show only open specs, look up a
built one on request with `node scripts/kit/facts.mjs specs --all` or in `docs/specs/` (template: `docs/template/specs/`). An ADR is only needed at the
existing decision thresholds.

The architect writes it (ADR 0128). The main session
first asks the owner the open decisions and hands the answers over.
Spec and build go in one PR (ADR 0062): after the spec review (step 7) the tester writes the tests on ultra, otherwise the
developer first, and the developer continues building on the same branch; the owner's approval on the PR is the decision. In
an app a path of R-WORK-05 is built only once the spec with status `approved` is on main (decision PR, R-WORK-05). The route changes
nothing about spec review or owner decision. Changing binding specs in substance follows the existing decision route. Of the rulebook you read only the affected chapters (`node scripts/kit/facts.mjs chapter <n>`).

Steps:
1. A resource with an owner per row: `pnpm new:resource <name>` creates the skeleton `docs/specs/<name>.md` (only the
   main session; as architect you copy it yourself, see `docs/golden-path.md`). Short app work without a migration on existing rows, roles/RLS model or `security definer`:
   copy the mini spec `docs/specs/_mini.md`. Otherwise: copy `docs/specs/_template.md`. The target is
   `docs/specs/<name>.md` (template: `docs/template/specs/<name>.md`), with `status: approved` (`proposed` only for a deliberately parked proposal).
2. Every heading of the template stays and has content; a heading that does not apply gets "n/a — reason",
   never omit it (a missing or empty heading in a new or changed spec makes `pnpm ratchet` red, spec
   spec-koppen). Quote texts verbatim. End each testable criterion with `Test:` and the file naming `<namespace>/AC-n`.
   Append `(new)` for a missing file. In the build PR, the developer leaves the spec unchanged (R-ROLE-01).
   The main session or architect verifies that the file names the AC ID and removes `(new)` from the spec (R-WORK-08).
   That test file naming the ID makes the AC built; another test file does not count. A spec that the PR builds is `approved`. `pnpm ratchet` rejects a new or changed AC without a valid `Test:` and
   a built AC with `(new)`, a missing file, a missing ID or lost coverage (ac-toets/AC-7, ADR 0104).
   Put CI-only or PR-step evidence in the Test plan (mini spec: PR description). State no build status in prose ("all parts are built"): it follows from the AC coverage (lesson #1570).
3. "Copy the shape of": per line an existing path from `docs/golden-path.md` (account management) and what you take over.
   "Reuse and UX": name the existing components (`node scripts/kit/code-map.mjs --components <words>`); a new component only with a reason. On a screen the table of parts (skill `design`) stands here.
4. "Routes and error codes": reuse existing codes from the facts; a new code gets a text. For every
   path parameter record the shape, contract schema and validation before an external call. Check the error order and pre-steps
   against "Path parameters and error order" in `docs/golden-path.md`, including combined error cases.
5. Open decisions go in "Open questions": `⚠ open` without a recommendation (blocks `approved`), otherwise with `Recommendation:`. Fill in no assumption; ask the owner.
6. Closing check:
   - verify "Copy the shape of" paths (`pnpm ratchet`) and consistent route, permission, table and error code names;
   - define each path parameter's shape and contract schema. Reject invalid input before external calls;
   - each app action that changes data: the spec says that it is logged (`ctx.audit`), or that it is not;
   - every key and id says where its value comes from; one that a user can send is checked before it is used (PR #1711);
   - a rule about rights or data stands in the text of everyone who must follow it: who writes the data and who reads it (PR #1706);
   - pre-steps preserve role and MFA errors. Test combined errors against the expected code;
   - each AC can fail. Its `Test:` file names its ID (`pnpm ratchet`, ac-toets); an AC over two code paths is two ACs (lesson #1553), and a testable rule under "Edge cases" is an AC too (lesson #1149);
   - an AC that refuses something names the whole class ("anything a mail program makes a link of") or what alone is allowed. The forms in the request are examples, unless the owner says the list is complete. What is clearly the same thing is refused too; a class that also stops harmless input names that input and goes to the owner as an open question with a `Recommendation:`. Another program reads the same input (a shell, git, a mail program): a test, written before the code, gives generated input to the refusal and to that program and compares the answers. For the role gate R-ROLE-10 and R-ROLE-11 go first (lesson #1890);
   - an AC that a scan or generated list finds every X gets a second AC with evidence from outside that scan: a list made independently (an audit, another parser), frozen as a fixture, of which the scan finds each item in its own form, not as part of another entry, or a named exception list holds it; a list derived from that fixture gets the same AC (lesson #1145);
   - flag any AC that expands a skill's `allowed-tools`. Claude Code auto mode can refuse this even with chat approval.
     Before building, confirm with the owner who can edit the frontmatter (lesson #1537);
   - an AC with a prohibition or absence ("no", "without", "never") about the same output as another AC names the exception with the id of that AC, for example "no row of B, except A's own rows from AC-5" (lesson #1081);
   - verify claims about scripts, cages, hooks and checks against code and cite `file:line`. Before review, run
     each AC's text or search pattern on the repo. Cite actual hits (`file:line`) in the AC as recognized or allowed examples (lesson #1005);
   - "Also affects" names the checks the spec touches: `check:migrations`, `check:secdef`, `test:db`/policies, `test/security/app/resources.ts`, a permission test per forbidden role;
   - after spec review, the developer stubs new modules with final signatures before tests so assertions can fail (`.claude/agents/tester.md` point 4, lesson #677);
   - a new or changed hook in `queries.ts` (query or mutation): the spec gives its name, input and result under "Reuse and UX", as the tester and the developer both build on it;
   - if the spec widens a refusal of the role gate: check it against R-ROLE-10 (do not strip further, except read forms) and the accepted false positives in R-ROLE-11, and name a clash in the question to the owner; every fallback in such a widening names a mechanism that really changes the behaviour, not a flag that is already on (lesson #956);
   - for an integration (skill `new-integration`): every trait built according to `node scripts/kit/facts.mjs integrations`, every call with the six fields from "Integration", only the app ADR names the partner;
   - no `⚠ open` with `approved`: resolve the question with the owner first, or give it a `Recommendation:`.
7. Have the reviewer check every spec in spec review mode (`.claude/agents/reviewer.md`), before building; the reviewer also checks whether the work is ultra or on a path of R-WORK-05.
8. Commit the spec before the first code or test (agreement, ADR 0089 point 8; no longer a check). A path of R-WORK-05 in an app: its own decision PR with only the spec, building in a following PR (R-WORK-05); in the template one PR. See `docs/operations/agent-walkthrough.md`.
