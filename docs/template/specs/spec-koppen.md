---
status: approved
namespace: spec-koppen
---

# Every heading of the spec template is present

## Goal

A new or changed spec has every heading of its template, with content; a heading that does not apply stays in place
with "n/a — reason" (owner decision B2, review 2026-12-01, finding `spec-skeleton-omit-heads`), so that a spec author
does not have to guess and the spec review does not argue about the form.

## Roles and who sees what

No user roles: a check in `pnpm ratchet` (local, pre-push via `gate:fast`, CI). Whoever writes a spec (architect in an
app, main session in the template) sees the message with the spec, the heading and what is missing.

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no route or permission.

## Integration

n/a — no external service.

## Copy the shape of

- `scripts/kit/check-docs.mjs` — `coverageShrink`: per spec in the worktree the text at the merge base (with renames) from
  `coverageAgainstBase`, strict via `docsShrink`; `skeletonViolations` for the mini marker. Not `sectie`: it does not
  escape the heading and matches with `\b`; here a heading is escaped and compared anchored (`^## <kop>\s*$`).
- `scripts/kit/ac-check.mjs` — `acItems` and `normalize`: when an AC item is new or changed (AC-3).

## Reuse and UX

n/a — no UI; the message follows the shape of the other ratchet messages (`✗ <check>: <sleutel>` and one line of
explanation).

## Acceptance criteria

The full template has the headings Doel, Rollen en wie wat ziet, Datawijzigingen (met grants), Routes en foutcodes,
Koppeling, Kopieer de vorm van, Hergebruik en UX, Acceptatiecriteria, Randgevallen, Raakt ook, Buiten scope, Testplan and
Open vragen. The mini template (`sjabloon: mini` in the front matter) has Doel, Rollen en wie wat ziet, Routes en
foutcodes, Kopieer de vorm van, Acceptatiecriteria, Hergebruik en UX, Datawijzigingen (met grants) and Open vragen. A
heading counts when it occurs as a line `## <kop>`, optionally with whitespace after it (`## Doel en scope` is not the
heading Doel); the order does not count. A spec is a file
matching `SPEC_FILE` that is tracked, as it stands in the worktree.

- **spec-koppen/AC-1** — Given a spec that does not exist at the merge base with origin/main and misses a heading of its
  template, when `pnpm ratchet` runs, then the result is red with key `docs:<spec>:kop-ontbreekt:<kop>` and a message
  that names the spec and the heading and says that a heading that does not apply stays in place with "n/a — reason";
  a mini spec is checked against the mini headings, and a heading that is only in the full template may be missing in a
  mini spec.
  Test: `test/rails/spec-headings.test.ts`
- **spec-koppen/AC-2** — Given such a spec with a heading of its template under which, up to the next `## ` heading, only
  whitespace or an HTML comment stands, or only "n.v.t." without a reason (also "n.v.t" or "N.v.t." with only punctuation
  or dashes after it), then the result is red with key `docs:<spec>:kop-leeg:<kop>`. Text under a `### ` subheading
  counts as content; "n.v.t. — geen database." counts as content. Test: `test/rails/spec-headings.test.ts`
- **spec-koppen/AC-3** — AC-1 and AC-2 also apply to a spec that exists at the merge base and is changed: it has an own
  AC item that does not occur there equal after normalization (as ac-toets/AC-2 determines it), or its set of `## `
  lines differs from the one at the merge base; if git recognizes the file as renamed (`git diff -M`), the comparison is
  with the old path. No message for a spec that only changes elsewhere in the text (a link, a path, a sentence outside
  the AC items), that is only renamed, for a spec with
  `status: vervallen` and for files outside `SPEC_FILE` (such as `_template.md`, `_mini.md` and `archief/`). Without a
  merge base the rule checks nothing; the existing `withoutBase` gives the message for that.
  Test: `test/rails/spec-headings.test.ts`
- **spec-koppen/AC-4** — The rule runs in `docsShrink` of `scripts/kit/check-docs.mjs`: a violation is always red and
  `pnpm ratchet:update` does not take it into `.kit/baseline.json`. Test: `test/rails/spec-headings.test.ts`
- **spec-koppen/AC-5** — The lists `HEADINGS_FULL` and `HEADINGS_MINI` that `scripts/kit/check-docs.mjs` exports are exactly
  the `## ` headings of `docs/specs/_template.md` and `scripts/kit/templates/spec.md.tmpl` (full) and of
  `docs/specs/_mini.md` (mini), as a set (the order may differ); none of those three templates contains the word
  "weglaten" or a sentence with "laat" followed by "weg", and each names "n.v.t. — reden". Also `.claude/agents/architect.md`
  (English, english-conversion-rulebook/AC-14) and `.claude/skills/spec/SKILL.md` (English, english-conversion-rulebook/AC-16),
  which repeat the rule, name "n/a — reason", contain "omit" only as "never omit" and no sentence with "leave" followed by
  "out". Test: `test/rails/spec-headings.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Existing spec, unchanged, misses headings | no message (AC-3; no mass change) | n/a |
| Existing spec, one AC changed, misses headings | red (AC-3): the author adds the headings | n/a |
| Existing spec, only a link or path adjusted | no message (AC-3) | n/a |
| Existing spec gets an extra heading | heading set changed: red if a heading is then still missing (AC-3) | n/a |
| Spec only renamed | no message (AC-3) | n/a |
| Heading with other capitals or extra text (`## Doel en scope`) | does not count as that heading (AC-1) | n/a |
| Extra heading that is not in the template | allowed | n/a |
| Heading with only a table header or placeholder (`<één zin>`) | counts as content; the spec review catches a forgotten placeholder | n/a |
| The skeleton of `pnpm new:resource` | has every heading with content, so that a fresh skeleton is not red | n/a |
| Spec not tracked | counts only after `git add`, as with `check-docs` | n/a |
| `## ` line in a fenced code block | counts as a heading (like `sectie` in check-docs); avoid such a line in a spec | n/a |
| Renamed spec without `namespace:` | the names of the old and the new path count as own, in both texts (AC-3) | n/a |

## Also affects

`scripts/kit/check-docs.mjs` (line 23 in the header comment, `docsShrink`, the exports), `docs/specs/_template.md`,
`docs/specs/_mini.md`, `scripts/kit/templates/spec.md.tmpl`, skill `spec` steps 1 and 2, R-WORK-07 and R-WORK-18 in
`docs/framework.md`, `scripts/kit/gates.mjs` (description of `pnpm ratchet`), `test/rails/new-resource-spec-form.test.ts`
if it checks the skeleton, a changelog fragment. The texts that name the rule land in the same PR as the build.
`MINI_HEADINGS` (line 3, five headings, all mini specs) stays unchanged next to `HEADINGS_MINI` (only new or changed),
so that existing mini specs do not turn red. `check:migrations`, `check:secdef`, `test:db`/policies,
`test/security/resources.ts` and permission tests: n/a (no database, route or permission).

## Out of scope

Completing existing specs (assignment WP13: no mass change); the order of the headings; checking whether a placeholder is
filled in.

## Test plan

`test/rails/spec-headings.test.ts`: per AC a temporary git repository with an `origin/main` (base) and a worktree (head),
like `test/rails/ac-check.test.ts`, and `docsShrink` as entry point; AC-5 reads the three templates from the repo. Per AC at
least one failing case that must be red (R-PRIN-04).

## Open questions

- **OV-1 ✅ decided** — A heading that does not apply stays in place with "n/a — reason" (owner B2, 2026-12-01).
- **OV-2 ✅ decided** — The rule applies to new and changed specs; existing specs stay as they are (assignment
  WP13, 2026-12-01).
- **OV-3 ✅ decided** — "Changed" is a new or changed AC item or a changed heading set, not every text change,
  so that a link fix or path rename across many specs does not force headings (the owner left the choice to the main
  session, stability first, 2026-12-01).
