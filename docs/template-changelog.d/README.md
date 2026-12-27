# Changelog fragments

A template PR with a change that a user or app notices adds a fragment here instead of a line in
`docs/template-changelog.md` (spec `template-release`, ADR 0094). That way two open PRs do not collide on the same file.
`pnpm template:release <x.y.z>` merges the fragments into a release and deletes them. This file is not a fragment.

## Name

The branch name in lower case, with every character outside `a-z`, `0-9` and `-` replaced by `-`, plus `.md`:

| Branch | Fragment |
|---|---|
| `docs/spec-template-release` | `docs-spec-template-release.md` |
| `chore/template-release-0.3.0` | `chore-template-release-0-3-0.md` |
| `dependabot/npm_and_yarn/vite-7.1.2` | `dependabot-npm-and-yarn-vite-7-1-2.md` |

A fragment has one kind. If a PR has items of more than one kind, it adds one fragment per kind with the
suffix `-2`, `-3` (`docs-spec-template-release-2.md`).

If a fragment with that name is already on `main` (a reused branch name, as in a cloud session), it has not been
released yet: leave it and take the next free suffix. `pnpm ratchet` refuses a changed fragment
that is already on the merge base (`docs:fragment-behoud:<bestand>`, lesson #877). If such a fragment must deliberately
differ, delete it and add a new fragment.

A released section `## [x.y.z]` in `docs/template-changelog.md` does not change either: `template:release` only takes
fragments, so a line there falls outside every release. `pnpm ratchet` refuses a changed or removed released
section compared with the merge base (`docs:changelog-behoud:<versie>`, lesson #837); put the change here as a fragment.

The one exception is a translation out of Dutch: the heading line stays byte-equal, the B1 buckets and B2 structure stay
equal, and every changed text unit goes from Dutch to English (spec english-conversion-docs D1,
`scripts/kit/check-docs.mjs` rule 19).

## Shape

```markdown
---
soort: toegevoegd
---

- <wat verandert, met spec en pad>

### Bij een update

- <wat een app moet doen, zelfstandig leesbaar>
```

- `soort` is one of `toegevoegd`, `gewijzigd`, `opgelost`, `verwijderd`, `documentatie`; it sets the
  subheading in the release.
- After that at least one list item (`- …`); a continuation line of an item is indented.
- The only allowed heading is `### Bij een update`, at most once and with at least one list item under it. Leave the
  heading out if an app has nothing to do. In the release a note stands apart from the item above it: write it so that
  it can be understood without that item. With a note the next release is a minor, otherwise a patch.
- Leave the steps for the ruleset of GitHub out of a note: the PR text of `pnpm kit:update` gives them with their moment
  (spec `kit-update-text`, "The ruleset").
- If a note must happen before the template merge (in its own PR on `main` of the app), it literally contains the
  marker `eerst in een eigen PR` (for example "Voeg eerst in een eigen PR … toe"). `pnpm template:status` puts such a
  note at the top under "Before the merge (own PR):" and the rest under "After the merge:"
  (`scripts/kit/template-status.mjs`, `VOORAF`, lesson #808). Without the marker an app carries out the note only
  after the merge.

`check-docs` checks the shape (`docs:changelog-fragment:<bestand>`, via `pnpm ratchet`). In the template
`pnpm check:docs-drift` warns when a PR changes something outside `docs/` and `test/` without a fragment; that does not
block, the reviewer judges whether an app notices the change.
