---
name: spec
description: Write a spec for new features, pages, interactions, migrations, routes or permissions following docs/specs/_template.md. Reuse fitting specs; limited fixes need no new document.
---

# Writing a spec

The architect writes it, for a new feature, page, interaction, migration, route or permission (full and risk routes). A light fix gets no spec. Reuse a fitting spec in `docs/specs/`; an ADR is needed only for a new decision at an existing threshold. Spec and build go in one PR; after the spec review the tester (risk work) or the developer writes tests first.

Read `src/shared/permissions.ts`, `src/shared/errors.ts` and `db/schema.snapshot.sql` for existing names.

1. Copy `docs/specs/_template.md` to `docs/specs/<name>.md`, `status: approved` (`proposed` only for a parked proposal). Mark the route: `light`, `full` or `risk`.
2. Every heading stays with content; one that does not apply gets "n/a — reason". Texts verbatim. Acceptance criteria are testable: each ends with `Test:` and the test file that names `<namespace>/AC-n`, with `(new)` until it exists.
3. "Copy the shape of": per line an existing path from `docs/gouden-pad.md` and what to take over. "Reuse and UX": name existing components; a new one only with a reason.
4. "Routes and error codes": reuse existing codes; a new code gets a text. For every path parameter record shape, schema and validation before any external call.
5. Open decisions go under "Open questions": `⚠ open` without a recommendation blocks `approved`; otherwise add `Recommendation:`. Assume nothing; ask the owner.
6. Closing check:
   - paths in "Copy the shape of" exist;
   - route, permission, table and error code names match across the spec;
   - every AC can fail and names its test; an AC with a prohibition about the same output as another AC names the exception by AC id;
   - claims about existing behaviour name `file:line` and were read against the code;
   - "Also affects" names the checks touched (`check:migrations`, `check:secdef`, `test:db`, a permission test per forbidden role);
   - a new module has a stub with final signatures so tests fail on an assertion, not an import;
   - an integration follows `new-integration`;
   - no `⚠ open` together with `approved`.
7. Have the reviewer check the spec in spec review mode before building. Commit the spec before the first code or test.
