---
name: spec
description: Write the brief (full) or the spec (ultra) before building a new feature, page, interaction, migration, route or permission. Reuse fitting specs; limited fixes need no document.
---

# Writing a brief or a spec

Also read `docs/app-skills/spec.md` with your first reads: what this app adds to this text. Not there: go on without a word. Limits: "App rules" in `CLAUDE.kit.md`.

All full work starts from a **brief**, ultra work (every new or widened permission too) from a **spec**. A lite fix gets neither. In doubt the higher route. Read `src/shared/permissions.ts`, `src/shared/errors.ts` and `db/schema.snapshot.sql` for existing names.

Before this comes the skill `intake`; a subagent skips it. The main session comes here after the yes on the plan card (an unattended assignment can be that yes) or, on full only, with a ready ticket whose card it sent with a message tool. Neither: go back to `intake` first.

## Brief (full)

The main session writes it before the build, at most 20 lines, one statement per line. It is no file in the repo: it goes in the PR body, whole into the handover to the `developer`, and first to the `reviewer`.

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

- "Done when" walks through: the normal case, every error with its code, invalid path parameters and combined errors (`docs/golden-path.md`), nothing found, a role that may not, a row of someone else, limits, and on a screen loading, empty, error, busy, keyboard and new text verbatim. What applies gets a line that can fail; two code paths are two lines. The test title says the same as the line: on full the tests are the only record.
- "Done when" also asks, for each action: what happens to what the user entered, where the focus goes, and what Back, reload, a second click, a late answer or data that changed meanwhile does. User text that reaches a query pattern, file, link or other program gets a line of its own; when it can inject, the work is ultra.
- A line that refuses something names the whole class or what alone is allowed, as in step 6. If it also stops harmless input, ask the owner before the build. The comparison with another program is a "Done when" line of its own.
- "Also affects": every place that shows or uses the same data or list, found by a search, not from memory. In a larger app this line matters most.
- A change of behavior on a screen has at least one "Done when" line whose test is in `e2e/`, so the browser test is there before the review.
- "Tests that change": search for tests that expect the exact list, text or output you extend, unit and e2e.
- "Layers": name the imports of each new module and check them against the layer rules in `AGENTS.md`.
- "Living specs": search `docs/specs/` for the behaviour and for every test file that changes. A criterion that becomes untrue is updated in this PR; new behaviour beside it needs no new criterion.
- An action that changes data: "Choices" says that it is logged (`ctx.audit`), or that it is not.
- Reuse existing components and error codes; a new one only with a reason under "Choices". A missing owner decision is no choice: ask it first.
- On a screen the table of parts (`### Parts`, skill `design`) stands below the brief and does not count for its lines; a new part names the nearest component and its lack there, and the reviewer checks that by a search.
- Does not fit: split the work, each part with its own brief, or write a spec. Never drop a criterion to fit. A mechanism that other features build on gets a spec, also on full.
- A line that changes after the review goes under "Choices" with its old and new text, and the reviewer reads it again.
- Work of the ultra list in it, also when it shows up during the build: stop, go to ultra, write the spec from the brief.

## Spec (ultra)

The architect writes it. Reuse a fitting spec in `docs/specs/`; an ADR is needed only for a new decision at an existing threshold. Spec and build go in one PR; after the spec review the tester writes the tests first.

1. Copy `docs/specs/_template.md` to `docs/specs/<name>.md`, `status: approved` (`proposed` only for a parked proposal). Mark the route: `ultra`, or `full` for a mechanism that others build on.
2. Every heading stays with content; one that does not apply gets "n/a — reason". Texts verbatim. Acceptance criteria are testable: each ends with `Test:` and the test file that names `<namespace>/AC-n`, with `(new)` until it exists.
3. "Copy the shape of": per line an existing path from `docs/golden-path.md` and what to take over. "Reuse and UX": name existing components, searched as "Facts" in `.claude/repo.md` says; a new one only with a reason. On a screen the table of parts (skill `design`) stands here.
4. "Routes and error codes": reuse existing codes; a new code gets a text. For every path parameter record shape, schema and validation before any external call.
5. Open decisions go under "Open questions": `⚠ open` without a recommendation blocks `approved`; otherwise add `Recommendation:`. Assume nothing; ask the owner.
6. Closing check:
   - paths in "Copy the shape of" exist;
   - route, permission, table and error code names match across the spec;
   - every AC can fail and names its test; two code paths are two ACs, and a testable edge case is an AC; an AC with a prohibition about the same output as another AC names the exception by AC id;
   - an AC that refuses something names the whole class ("anything a mail program makes a link of") or what alone is allowed. The forms in the request are examples, unless the owner says the list is complete. What is clearly the same thing is refused too; a class that also stops harmless input names that input and goes to the owner as an open question with a `Recommendation:`. Another program reads the same input (a shell, git, a mail program): a test, written before the code, gives generated input to the refusal and to that program and compares the answers;
   - each app action that changes data: the spec says that it is logged (`ctx.audit`), or that it is not;
   - every key and id says where its value comes from; one that a user can send is checked before it is used;
   - a rule about rights or data stands in the text of everyone who must follow it: who writes the data and who reads it;
   - claims about existing behaviour name `file:line` and were read against the code;
   - "Also affects" names the checks touched (`check:migrations`, `check:secdef`, `test:db`, a permission test per forbidden role);
   - a new module has a stub with final signatures so tests fail on an assertion, not an import;
   - a new or changed hook in `queries.ts` (query or mutation): the spec gives its name, input and result under "Reuse and UX", as the tester and the developer both build on it;
   - an integration follows `new-integration`;
   - no `⚠ open` together with `approved`.
7. Have the reviewer check the spec in spec review mode before building; the reviewer reads the file, so it need not be committed yet. Then commit the spec, before the first code or test.
