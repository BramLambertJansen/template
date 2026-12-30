---
status: approved
namespace: english-part-tests-retired
---

# The part tests of finished translation work make way for one check on new Dutch

## Goal

The 66 test files that compare finished translated files with a frozen list go, with their two helpers and four fixture folders
(403 files, about 84,200 lines), and one fast check stops new Dutch in every file. What still protects something moves first
(ticket 25, piece 1, [ADR 0132](../adr/0132-one-check-on-new-dutch.md)). Route: ultra (it replaces a guard).

## Roles and who sees what

| Role | Does | May not |
|---|---|---|
| main session, developer | translates new Dutch, or names it on a `Dutch-kept:` line in the PR body | bring back a list of allowed Dutch texts |
| reviewer | reads the listed texts and the reason; reads what the check does not count | take the line as consent |
| owner | lands the PR; said yes to removing these tests on 27 December 2026 (R-TEST-02) | — |

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no route; the exit codes are in the criteria.

## Integration

n/a — no external service.

## Copy the shape of

- `scripts/kit/budget.mjs` — strict only on a pull request, the line in the PR body, one `git cat-file --batch` for all blobs.
- `scripts/kit/floor-gate.mjs` — an unreadable side is red everywhere, never a skip.
- `test/rails/budget.test.ts` — cases on a real temporary git repository.

## Reuse and UX

Reused: `extractUnits`, `isDutch`, `EXCEPTIONS` and the counting rules of `scripts/kit/check-language.mjs`, `vergelijkingsbasis`,
`inTemplate`, and the body reader of `scripts/kit/budget.mjs` (made general over the label; `Factory-growth:` behaves as before).
No new dependency and no workflow change: CI already gives every gate `PR_BODY` and `GITHUB_EVENT_NAME`. No screen.

### How the check works (binding)

Since phase 9 [english-conversion-contract](english-conversion-contract.md), rule 3, makes the check strict per change (ADR 0132, `Revised:`):
points 1, 3, 4 and 5 say what holds now.

1. **Command.** `pnpm check:language` is the check. `--all` lists every Dutch text, name and path in the tree and exits 1 when there is
   one, `--units <file>` stays.
2. **Files.** The paths of `git diff -M <merge-base>...HEAD`; a rename pairs the old with the new name. An excepted file takes no part
   on either side. The check reads commits, not the working tree.
3. **Per file**, compare the counted Dutch texts of both sides, each as often as it occurs. *New* is at HEAD and not at the base; *left*
   is at the base and not at HEAD.
4. **Moves first.** A new text that left another changed file, also a deleted one, is a move and uses up that departed text, once.
   When the text left several files, the move takes it from the file with the most departed texts over new ones, at a tie from the first path; that shows only in the counts.
5. **Finding.** Every other new text is a finding. An edit within one Dutch text is a new text too, so it is translated (R-CODE-10).
6. **Outcome.** A finding is red on a pull request without a valid line, and a notice elsewhere or with the line. No base, a failed
   git call and an unreadable blob are red everywhere. An app has nothing to check.
7. **Names** are judged too, apart from texts (english-conversion-contract/AC-22,
   `scripts/kit/check-language-names.mjs:dutchNames`): `check:language: <file>: <n> new Dutch name(s), <m> gone`,
   and `--all` lists them apart.

Output, verbatim, per finding, then once the ask (`<text>` on one line, control characters escaped, at most 160 characters):

```text
check:language: <file>: <n> new Dutch text(s), <m> gone
  <file>:<line>: <text>
check:language: write it in English, or name why it stays in the PR body on a line that starts with Dutch-kept: and gives the reason
```

With a valid line the ask becomes `check:language: the PR body declares it with a Dutch-kept: line`. Clean:
`✓ check:language: no new Dutch in <n> changed file(s)`. The findings also go into the summary of the CI job, as those of
`check:budget` do. A green gate shows only its `⚠ ` lines (`scripts/kit/gate-fast.mjs`), so a green run with a finding ends with
`⚠ check:language: new Dutch in <files>; pnpm check:language lists it`.

### Where the protection goes

| Removed test | What it still guards | Where it goes |
|---|---|---|
| `english-strings-v` | the doctor's lines fold to one "stack down" line | moves: `test/scripts/doctor.test.ts`, AC-17 and AC-18 |
| `english-docs-environment`, `english-docs-setup`, `english-docs-operations-o`, `english-docs-guides-u`, `rulebook-english` | a heading that a script or skill names exists in the doc | moves: `test/docs/cited-sections.test.ts` (new), AC-19 |
| `english-strings-y` | the skeleton of `pnpm new:resource` passes the spec checks | moves: `test/rails/new-resource-spec-form.test.ts`, AC-20 |
| `english-docs-setup` | `pnpm app:init` cuts the setup section from the real README | moves: `test/scripts/app-init-template.test.ts` (withdrawn), AC-21 |
| `english-strings-j` | an error on a changelog fragment lists the kinds | moves: `test/scripts/template-release.test.ts`, AC-22 |
| `english-strings-k` | the attack corpus does not shrink, get softer or gain an accepted gap unseen | moves: `test/rails/attack-corpus-size.test.ts`, AC-23; the verdict per row stays with `test/hooks/role-gate-attack-corpus.test.ts`, a dropped command with `test/hooks/dropped-rows.test.ts` |
| `english-strings-h` | owners of paths | covered: `test/rails/codeowners-template-regime.test.ts` |
| `english-strings-z` | issue form and PR template | covered: `test/rails/lesson-template.test.ts`, `test/scripts/lesson-lint.test.ts`, `test/rails/pr-text.test.ts` |
| `english-docs-changelog` | release headings, no lost notes, one line under `[Unreleased]` | covered: `test/rails/changelog-retention.test.ts`, `test/scripts/template-release.test.ts`, `test/scripts/template-changelog-unreleased.test.ts`; that the line is English: AC-1. The headings and example of the fragment README: dropped |
| `english-docs-roadmap` | structure and statuses | covered by `check:roadmap` and its tests until ADR 0134 removed the roadmap |
| `english-docs-history` | the archive of the roadmap stays byte-equal | dropped: the archive itself went with ADR 0134 |
| `english-docs-guides-u`, `english-docs-operations-p` | norms, recipes, runbooks, "Een tweede schil" in `docs/golden-path.md` | covered: `scripts/kit/norms.mjs`, `check-docs`, `test/docs/mail-outbox-runbook.test.ts`, `pnpm check:shells` (`test/rails/check-shells.test.ts`) |
| the other `english-strings-*`, `english-docs-*`, all `english-comments-*`, `english-part` | the translation itself | one-off proof, given; new Dutch: AC-1 |

A row under "moves" also loses its one-off part. Dropped with `english-strings-y`: the order of the headings in `docs/specs/_template.md` and `_mini.md` (the set stays guarded by `test/rails/spec-headings.test.ts`). The rest of `rulebook-english`: no Dutch in the rulebook is AC-1; the import of `docs/app.md` in `CLAUDE.md`, the heading of the working agreements and the start of the facts line in `AGENTS.md`, and the headings of the skill `deliver` are covered by `test/rails/app-agent-rules-reading-path.test.ts`, `test/rails/intake-docs.test.ts`, `test/scripts/code-map-repo.test.ts`, `test/rails/deliver-skill.test.ts`, `test/rails/deliver-skill-text.test.ts` and `test/rails/minimum-route-docs.test.ts`.

## Acceptance criteria

The check, on a real temporary repository:

- **english-part-tests-retired/AC-1** — Given a pull request without the line that adds a Dutch text to a file (a doc, a comment and a printed string, one case each), when the check runs, then it exits 1 and prints file, line, text and both counts as under "Output"; a control character is escaped and a text of more than 160 characters is cut (one case each). Test: `test/scripts/check-language.test.ts`
- **english-part-tests-retired/AC-2** — Given an existing Dutch text that is edited and stays Dutch, then the file is a finding (english-conversion-contract/AC-9; was: no finding). Test: `test/scripts/check-language.test.ts`
- **english-part-tests-retired/AC-3** — Given a Dutch text that moves to another changed file, also out of a deleted file, then neither file is a finding. Test: `test/scripts/check-language.test.ts`
- **english-part-tests-retired/AC-4** — Given a Dutch text that moves away while its old file gets another Dutch text, then the old file is a finding: a departed text pays once, and only for its own move. Given the same text left two files and appears in a third, then the third is no finding, and a file that also got a new text is one. Test: `test/scripts/check-language.test.ts`
- **english-part-tests-retired/AC-5** — Given a renamed Dutch file, then it is no finding; with one Dutch text added, only that text is printed. Test: `test/scripts/check-language.test.ts`
- **english-part-tests-retired/AC-6** — Given a finding and a PR body with `Dutch-kept: <reason>` filled in, then the check exits 0 and still prints the texts. Test: `test/scripts/check-language.test.ts`
- **english-part-tests-retired/AC-7** — Given a line without a reason, with the literal `<reason>`, or inside an HTML comment (one case each), then the check exits 1. Test: `test/scripts/check-language.test.ts`
- **english-part-tests-retired/AC-8** — Given a finding outside a pull request, then the check prints it as a notice and exits 0; that run and one with a valid line also give the `⚠ ` line and the listed texts in the CI summary. Test: `test/scripts/check-language.test.ts`
- **english-part-tests-retired/AC-9** — Given no merge-base, then the check names the base it needs and exits 1, also outside a pull request. Test: `test/scripts/check-language.test.ts`
- **english-part-tests-retired/AC-10** — Given a `git diff` that fails, then the check exits 1 with the reason, also with a valid line. Test: `test/scripts/check-language.test.ts`
- **english-part-tests-retired/AC-11** — Given a changed file whose blob git cannot read, then the check exits 1 and names the file, also with a valid line. Test: `test/scripts/check-language.test.ts`
- **english-part-tests-retired/AC-12** — Given an app instead of the template, also without a base, then the check says there is nothing to check and exits 0. Test: `test/scripts/check-language.test.ts`
- **english-part-tests-retired/AC-13** — Given many changed files, then the check reads only their blobs, in one git process. Test: `test/scripts/check-language.test.ts`
- **english-part-tests-retired/AC-14** — Given a new Dutch text in an excepted file, a Dutch string in a test file or a Dutch string of two words, then there is no finding. Test: `test/scripts/check-language.test.ts`
- **english-part-tests-retired/AC-15** — Given the registry of gates, then `check:language` is a fast gate directly after `check:budget`. Test: `test/rails/gates.test.ts`
- **english-part-tests-retired/AC-16** — Withdrawn by ADR 0116 — `--all` replaces `--count` (english-conversion-contract/AC-10). Was: Given `pnpm check:language --count`, then it prints the counts per directory and exits 1 when one rose, 2 without a base.
- **english-part-tests-retired/AC-24** — Given a Dutch text that leaves an excepted file and appears in another file, then that file is a finding: an excepted file pays for nothing. Test: `test/scripts/check-language.test.ts`

- **english-part-tests-retired/AC-25** — Given a Dutch test name in a template with a `${…}` part, or behind any modifier of `describe`, `it` or `test`, such as `test.skipIf(…)(…)`, `test.for(…)(…)` and `describe.concurrent(…)` (one case each), then it is a test name and a finding. Test: `test/scripts/check-language.test.ts`

The moved protection:

- **english-part-tests-retired/AC-17** — Given the real `doctor.sh --quick` with the stack down, when `doctorKort` reads its output, then one line says so and names Postgres, Mailpit, the API and the web app. Test: `test/scripts/doctor.test.ts`
- **english-part-tests-retired/AC-18** — Withdrawn by ADR 0116 — the doctor and its reader go to an app in one update, and a parser knows only the English word (english-conversion-contract/AC-4). Was: Given the same output in the Dutch form of an older app (`niet bereikbaar`), then it folds the same way.
- **english-part-tests-retired/AC-19** — Given the table of cited sections in the test (citing file, doc, start of the heading), then every citing file holds that text and the file name of the doc, and the doc has a heading that starts with it; a renamed heading in a copy of a doc is named as missing. Test: `test/docs/cited-sections.test.ts`
- **english-part-tests-retired/AC-20** — Given the spec skeleton that `pnpm new:resource` writes, then `ac-toets` and `spec-koppen` report nothing on it. Test: `test/rails/new-resource-spec-form.test.ts`
- **english-part-tests-retired/AC-21** — Withdrawn by ADR 0133 (`app:init` is gone; the starter has its own README). Was: Given the README of this repository, when `pnpm app:init` plans, then the new README has no setup section of the template. Test: `test/scripts/app-init-template.test.ts` (withdrawn)
- **english-part-tests-retired/AC-22** — Given a changelog fragment without front matter, without a kind or with an unknown kind (one case each), then the error lists the five kinds. Test: `test/scripts/template-release.test.ts`
- **english-part-tests-retired/AC-23** — Given the attack corpus, then its sizes are exactly those of today: 48 forms, 15 state setters, 50 pairs of a base row and a role that give `deny` and 2 that give `ask`, 13 pairs of an allowed row and a role, and no accepted gap (`AANVAARD`); so a dropped role, a softer outcome and a new accepted gap each make it red; and every state setter before an allowed row gives `deny`, not `ask`, for each of its roles. A deliberate change edits the number in the same PR. Test: `test/rails/attack-corpus-size.test.ts`

AC-19 covers at least the headings that these files cite: of `docs/ENVIRONMENT.md` in `scripts/cloud-environment.sh`,
`scripts/cloud-setup.sh` and `rails/hooks/lib/role-gate.mjs`; of `docs/operations/agent-walkthrough.md` in `scripts/kit/metrics.mjs` and
`scripts/db-generate.sh`; of `docs/new-app.md` in `scripts/kit/new-app.mjs`, `scripts/doctor.sh` and
`scripts/check-snapshot.sh`; of `docs/golden-path.md` in the skills `new-route` and `spec`.

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| The line is added after CI ran | CI needs a new push to read it, as for `Factory-growth:` | n/a |
| A file swaps one Dutch text for an unrelated one | a finding (english-conversion-contract/AC-9) | n/a |
| A binary, or a file kind that `extractUnits` does not know | has no texts, no finding | n/a |
| A Dutch test name put together with `+`, or a title in a `test.each` table | counts as a string in a test file, so no finding (accepted, ADR 0132) | n/a |
| The detector takes an English text for Dutch | reword it, or name it on the line | n/a |
| A Dutch paragraph is split in two; a Dutch text is moved and edited in one PR; a Dutch string of two words grows to three | a finding: translate it or name it on the line | n/a |
| A release folds a Dutch changelog fragment into the changelog | a finding (the fragment is excepted and pays for nothing); fragments are written in English, so this is rare | n/a |

## Also affects

- **Check:** `scripts/kit/check-language.mjs` and `scripts/kit/check-language-cli.mjs` (also their headers, which still speak of a shadow
  runner), `scripts/kit/gates.mjs`, `test/scripts/check-language.test.ts` (cases of the old result change, R-TEST-02), the comment
  on `PR_BODY` in `.github/workflows/ci.yml` (left as it is, so no workflow change).
- **By path:** `scripts/kit/push-by-path.mjs` loses rules 2 and 3 and returns a plain list, as nothing is left to be unreadable;
  `scripts/kit/gate-push.mjs`, `scripts/kit/touched-tests.mjs` and the tests of all three follow; so does the spec `push-gate-by-path`.
- **Readers of the removed files:** `test/docs/workflow-push-docs.test.ts` (the heading becomes a literal), `test/rails/jsdoc-kept.test.ts` (withdrawn)
  (keeps only its check on the text of D9), `test/rails/build-skills.test.ts` and `test/support/build-skill-checks.ts` (paths),
  the comment in `test/scripts/template-changelog-unreleased.test.ts:42`. The names in `test/scripts/ci-cause.test.ts` are recorded log text and stay.
- **Starter:** no change: like `check:budget` the gate is of the template only, and AC-12 is the safeguard for an app made from the template.
- **Docs:** `scripts/cloud-setup.sh:33` (names `english-docs` in a comment), `docs/ENVIRONMENT.md` (names `english-docs-specs`), `docs/operations/agent-walkthrough.md` (a paragraph after `check:floor`),
  `docs/english-conversion.md` (withdrawn) (removed paths in ticked lines, criterion D, the proof of parts B, C, F, U and phase 7), ticket 25,
  a fragment in `docs/template-changelog.d/`.
- **Specs:** the withdrawals of ADR 0132, by the main session, in the form `Withdrawn by ADR 0132 (reason). Was: …`; an AC that keeps
  a test is rewritten with that path directly after `Test:`. In 26 other specs a removed path gets `(withdrawn)`; `pnpm ratchet` names
  each one. `push-gate-by-path/AC-4` keeps the lists for format and lint and the rename, AC-8 names
  rules 1 and 4. Four lists under "Copy the shape of" in the `english-conversion-*` specs lose a removed path.
- **Checks:** `pnpm ratchet`, `pnpm typecheck`, `pnpm lint`. No migration, policy, permission or `test/security/app/resources.ts`.

## Out of scope

- The translation itself, and Dutch names, test strings and file names (phases 7 and 9).
- The tools of the conversion: `check:invariance`, the word tables, the rename map, the glossary, `strings-tools/`, `expand/`.
- The three other pieces of ticket 25, and `rails/hooks/**`, `starter/hooks/**` and existing files in `test/hooks/`, which another change holds now.

## Test plan

- Order: the tester writes AC-1 to AC-25 first; the moved tests are green before a removed test goes.
- In the PR: AC-19 to AC-23 each shown red once on a deliberate break, and the time of the check on the PR itself.
- In the PR: `git diff --stat` of the removal, and that `test/scripts/fixtures/english-conversion/` keeps the folders that tools read.
- `pnpm ratchet` is green with every withdrawal in place; CI runs the whole suite, which shows any reader missed above.
- Replay before the build: of 253 merged PRs since 20 December 2026, 20 would have needed the line or a translation; that count is from before AC-25.

## Open questions

None. Choices made within the decision of the owner, open to change in the review:

- A departed text pays once, for its own move only. A looser rule gave the same 20 of 253 and lets a move hide a new text.
- The check's own message asks for the line; the PR template and `pnpm pr:preflight` stay as they are.
- AC-23 pins exact numbers: with a minimum, each added row would leave room to drop or soften another one unseen.
- Test names in templates count too (AC-25): most of the Dutch that is left is test names.
- The cited sections are a table and no scan: a scan finds words that name no heading.
