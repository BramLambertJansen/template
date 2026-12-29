---
status: approved # #748
namespace: app-padtabel
---

# Own protected paths of an app

## Goal

An app protects its own paths in `.claude/gates.app.json`, a file of the app that supplements the template's path table without changing `.claude/gates.json`, so that a template update gives no conflict in the path table and no app row makes a template path looser.

**Checked against framework §1.** Trigger: the order the owner approved on 2026-11-15 ("prima volgorde - ga door"), step 1 "app-configuratie naast templateconfiguratie", and the line "Out of scope" of spec [template-update](template-update.md). No new dependency. Part 1 of that step, the template repo out of the configuration, is in spec `template-repo` (separate PR); the two are independent.

## Roles and who sees what

| Role | Does | May not |
|---|---|---|
| every role | reads the level with `facts.mjs pad <pad>`, also for an app row | — |
| main session (in an app) | writes `.claude/gates.app.json` after owner approval (the file is altijdVragen and besluit-pr) | make a template row looser |
| developer, architect, tester, reviewer | — | write `.claude/gates.app.json` (floor) |
| owner | approves the PR with the app file (code owner) | — |

## The problem

In an app `.claude/gates.json` belongs to the template: a template update overwrites or merges it. The path table spec lets an app add its own rows (edge case "App adds its own rows"), but only in that file, so every change of the path table in the template then gives a conflict in the app. An app that adds nothing cannot protect its own sensitive paths (for example a payment module) more strictly than `src/**` (decision `agent`).

## Design

- **File.** `.claude/gates.app.json` is optional and has exactly the shape `{ "$comment"?: <tekst>, "paden": { "<glob>": { "schrijven"?: …, "besluit"?: … } } }`. Every other key is red in check-docs; the readers read only `paden`. That way the file cannot override `merge`, `autoRunner`, `schrijfrecht`, `onderhoud`, `goedkeurders` or `template`; their readers (`runner-authority.mjs`, `pr-merge.mjs`, `pr-verify.mjs`) do not read the file.
- **What an app row may do.** Only add or tighten:
  - `schrijven` is `gate` or `voorReview`; not `altijdVragen`, because that level mirrors to the Edit `ask` in `.claude/settings.json` (padtabel/AC-7), and that one also belongs to the template: an app row with `altijdVragen` would bring back exactly the conflict. In an app maintenance mode is off (R-ROLE-02), so for the role gate `voorReview` is as strict there as `altijdVragen`; with `besluit-pr` the path is also critical.
  - `besluit` is `eigenaar` or `besluit-pr`; not `agent`, because a path that matches no template row has `eigenaar` by default, and an app row with `agent` would then make it looser (CODEOWNERS removes the owner).
  - A glob that is already in `.claude/gates.json` is not repeated by the app: tightening is possible with an own, more specific glob. That way the row of a template path stays in one place and there is nothing to compare.
- **Merging.** One pure function in `rails/hooks/lib/path-table.mjs`, `samengevoegd(ruw, app)`: `app` is the parsed app content or `null`. The result is `ruw` with `paden` = the template rows, followed by the app globs the template does not have; for the same glob (an error according to check-docs) the merged row per column is the maximum of `rijNiveau(templaterij)` and `rijNiveau(app-rij)`, written as a full row `{ schrijven, besluit }`; if one of the two is unreadable, the row is `STRENGST`. That way an unreadable template row never becomes readable and that error does not make anything looser either. A column the app row leaves out keeps the template's value. For reading, a forbidden value in an app row counts as follows: `agent` as `eigenaar`, `altijdVragen` stays `altijdVragen` (stricter is always possible); an unreadable app row counts, like a template row, as the strictest level (padtabel How it works 5). That way the app file never makes anything looser when read, not even if check-docs has not run yet. `padNiveau`, `afgeleid` and `padenVan` stay unchanged and get the merged object. `samengevoegd` throws if the app file is not an object, misses `paden` or it is not an object, or if `gates.json` is in the old shape (without `paden`) and there is an app file: the reader then fails closed instead of silently ignoring app rows. A second export `appGlobs(app)` returns the globs from the app file that the template does not have, for the source in `facts.mjs pad`.
- **Readers.** Every reader of the path table reads the app file from the same source as `gates.json` and passes on the merged object:
  - Role gate: `loadConfig(text, appText = null)` (`rolhek.mjs`) merges before `afgeleid`. `configuratie()` (`role-gate-context.mjs`) reads both from the anchor in a hook; outside a hook `gates.json` from `authority.trusted` and the app file with `basis.readOptional` from the same commit (`origin/main` or the base); only if `gates.json` comes from the worktree does the app file also come from the worktree. In a hook that costs a second checked walk to `.claude/`; a shared check for both files is allowed, if the result is the same.
  - **Absent or forged.** In a hook `vertrouwdeTekst` (`objects.mjs`) returns `null` for a missing file and for an object with a wrong hash; for the app file absent must mean "no app rows", and a forged object may not imitate that. Hence a variant `vertrouwdeTekstOptioneel(root, sha, pad)` that returns `{ afwezig: true }` only if a verified tree on the path does not contain the name, the text for a verified regular blob, and throws on a hash error, another mode or an unreadable tree (the role gate then fails closed, as with `gates.json`). The base object (`authority-context.mjs`) gets `readOptional`; outside a hook it reads every tree on the path with `git ls-tree` and returns `{ afwezig: true }` only if a readable tree misses the name; a git error (missing or damaged tree or blob), an intermediate step that is not a folder, and an end point that is not a regular file (symlink, gitlink, folder) throw. Git does not check the hash of a loose object there; outside a hook the base is a local ref, and CI is the boundary. In the worktree `ENOENT` is absent and every other error throws. Invalid JSON throws everywhere.
  - A base object without `readOptional` (older callers, test stubs): outside a hook the app file counts as absent; in a hook the role gate fails closed with `no checked .claude/gates.app.json in the anchor (ADR 0045)`.
  - `check-docs.mjs`: `padenViolations` (shape, row rules, duplicate keys, floor) stays on the text of `gates.json`; the app rules below run on the text of the app file, only if it is tracked; `schrijfrechtViolations` and `mirrorViolations` (CODEOWNERS and `ask`) run on the merged object. An app glob that CODEOWNERS cannot express (`patroon` in `codeowners.mjs`) reports `.claude/gates.app.json: paden.<glob>: …` instead of `.claude/gates.json`. Without an app file nothing changes.
  - `codeowners.mjs` (`main` and `codeownersTekst`) and `facts.mjs pad`: read the app file from the worktree if it exists and use `samengevoegd`. The header of the generated CODEOWNERS (`KOP`) also names `.claude/gates.app.json`.
  - Not changed: `app-init.mjs` (runs once on a fresh template copy, and there an app file is red) and `document-status.mjs` (`loadConfig(tekst)` works with the default `null`).
- **check-docs, new rules** (key `docs:gates-app:<…>`, text after `.claude/gates.app.json: `):
  - `unexpected key name <x>` for a key next to `$comment` and `paden`; `paden is no object`;
  - the same row rules as `gates.json` (unknown column or value, `row without a column`, `a glob does not start with !`, duplicate key in the raw text);
  - `paden.<glob>: altijdVragen is possible only in the template (floor and ask mirror); use voorReview with besluit-pr`;
  - `paden.<glob>: besluit agent is possible only in the template`;
  - `paden.<glob>: is already in .claude/gates.json; narrow it with an own glob`;
  - `exists in the template itself (onderhoud.repository is in .claude/gates.json); app rows belong in an app` (in the template every app file is red: maintenance mode would turn an app row with voorReview into a notice);
  - the consistency rule `schrijven <niveau> with besluit agent` lapses here because of the rule about `agent`.
- **Floor.** `.claude/gates.app.json` goes into `VLOER` (`path-table.mjs`): an own row in `.claude/gates.json` with `altijdVragen` and `besluit-pr`, an Edit rule in the `ask` of `.claude/settings.json` and a line in `.github/CODEOWNERS` (generated). That way the file is protected in the template and in every app like `gates.json`, also before it exists.
- **facts.** `facts.mjs pad <pad>` names a source from the app file as `<glob> (app)`: the glob is in `appGlobs(app)`.
- **CODEOWNERS.** `codeownersTekst` on the merged object; the order (first `*`, then `agent` rows, then the rest) still holds, so an app row with decision `eigenaar` or `besluit-pr` on a `src/**` path gets the owner back.

## Data changes (with grants)

n/a — no table or migration; the new file `.claude/gates.app.json` is under Design.

## Routes and error codes

n/a — no API route, permission or error code.

## Integration

n/a — no external service.

## Copy the shape of

- `rails/hooks/lib/path-table.mjs` `padNiveau` and `rang` for merging per column.
- `scripts/kit/check-docs.mjs` `padenViolations`, `rijMeldingen` and `padenSleutels` for the app rules.
- `rails/hooks/lib/objects.mjs` `vertrouwdeTekst` for the variant with absence.

## Reuse and UX

No screens. The messages are verbatim in the Design; in addition `facts.mjs pad`: `<pad>: schrijven <niveau> (<bronnen>), besluit <niveau> (<bronnen>)`, with an app source as `<glob> (app)`.

## Acceptance criteria

- **app-padtabel/AC-1** — `samengevoegd(ruw, null)` returns `ruw` unchanged (deeply equal). With an app row `payments/**` `{ schrijven: voorReview, besluit: besluit-pr }` `padNiveau('payments/x.ts', …)` gives voorReview/besluit-pr and `afgeleid` has `payments/**` in `gates`, `voorReview` and `kritiek`, not in `altijdVragen`. An app glob `__proto__` stays an own key of `paden` (the prototype of `paden` does not change) and `padNiveau('__proto__', …)` follows its row. Test: `test/rails/app-path-table.test.ts`
- **app-padtabel/AC-2** — The same glob in template and app gives the strictest per column when read (template `src/core/**` gate + app `src/core/**` `{ besluit: besluit-pr }` gives gate/besluit-pr; app `.claude/**` `{}` leaves `.claude/**` voorReview; an unreadable template row plus a valid app row on the same glob gives altijdVragen/besluit-pr), and check-docs is red with `is already in .claude/gates.json`. `samengevoegd` throws for an app file without an object `paden` and for `gates.json` in the old shape with an app file. Test: `test/rails/app-path-table.test.ts`, `test/rails/check-docs-app-path-table.test.ts`
- **app-padtabel/AC-3** — An app row with `besluit: agent` on a path without a template row gives decision `eigenaar` when read, and CODEOWNERS keeps the owner on that path; an unreadable app row gives altijdVragen/besluit-pr. Test: `test/rails/app-path-table.test.ts`
- **app-padtabel/AC-4** — check-docs with a tracked app file: every message from the Design appears for its case (unknown key, `paden` not an object, row errors, duplicate key, altijdVragen, agent, glob from the template, app file in the template); a valid app file is green if `.claude/settings.json` and CODEOWNERS are right, and CODEOWNERS without the app row is red. Test: `test/rails/check-docs-app-path-table.test.ts`
- **app-padtabel/AC-5** — Without an app file `samengevoegd(ruw, null)`, `codeownersTekst` and `padNiveau` per path from `git ls-files` give the same as with `ruw` alone, and the existing tests of role gate, check-docs and facts stay green (apart from the floor lists). Test: `test/rails/app-path-table.test.ts`
- **app-padtabel/AC-6** — Floor: without a row `.claude/gates.app.json` with altijdVragen/besluit-pr in `gates.json` check-docs is red; with the row the developer is refused on `.claude/gates.app.json` and the main session gets asked. Test: `test/rails/check-docs-app-path-table.test.ts`
- **app-padtabel/AC-7** — `vertrouwdeTekstOptioneel`: absent in a verified tree gives `{ afwezig: true }`; a regular blob gives the text; a forged loose object (wrong hash), a symlink or an unreadable tree throws. Outside a hook `trustedBase(…).readOptional` gives absent only if a readable tree misses the name (also if `.claude` is missing), the text for a regular file (also empty: `''`), and throws for a missing or damaged blob or tree object, a gitlink, a symlink or a folder on the path. Test: `test/hooks/app-path-table-outside-hook.test.ts`, `test/hooks/app-path-table-anchor.test.ts`
- **app-padtabel/AC-8** — Role gate in a hook (anchor set): with an app file in the anchor the app row applies (developer refused on `payments/x.ts` at voorReview); an app file only in the worktree does not apply; a forged app object in the anchor makes the role gate fail closed; no app file in the anchor: as now. Test: `test/hooks/app-path-table-anchor.test.ts`
- **app-padtabel/AC-9** — `loadConfig(tekst)` with one argument works as now; `loadConfig(tekst, appTekst)` merges; invalid JSON in `appTekst` throws. Test: `test/rails/app-path-table.test.ts`
- **app-padtabel/AC-10** — `facts.mjs pad payments/x.ts` with the app file from AC-1 shows `schrijven voorReview (payments/** (app)), besluit besluit-pr (payments/** (app))`. Test: `test/scripts/app-path-table-facts.test.ts`
- **app-padtabel/AC-11** — `codeowners.mjs --schrijf` with an app file writes the app row, and the header names `.claude/gates.app.json`. Test: `test/scripts/app-path-table-codeowners.test.ts`
- **app-padtabel/AC-12** — In a temporary app repo that starts with the output of `app:init` (`goedkeurders` changed, `onderhoud` gone) plus an own `.claude/gates.app.json`: the template adds a row to `.claude/gates.json` and the app runs `git merge template/main`; `.claude/gates.json` gives no conflict and the new template row and the app row both apply (`padNiveau`). CODEOWNERS can conflict; the repair is to generate it again (`docs/nieuwe-app.md`). Test: `test/scripts/app-path-table-merge.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| No app file (the template, a new app) | everything as now | n/a |
| App file only on a branch | the role gate reads it only after the merge (anchor = main); check-docs and CODEOWNERS in the PR do | n/a |
| App wants a path altijdVragen | not possible; voorReview + besluit-pr is as strict in an app for role gate and merge | n/a |
| Template later adds the same glob | when read, strictest per column; check-docs red until the app removes its row or makes it more specific | n/a |
| App row overlaps the write access of a role (e.g. docs on `docs/**`) | check-docs red (padtabel/AC-8), just as with a template row | n/a |

## Also affects

- Risk work (the role gate, a trust boundary, the safeguards themselves): separate tester; critical (`rails/hooks/**`, `.claude/gates.json`, `.claude/settings.json`, `.github/CODEOWNERS`): the owner approves the PR. The main session writes the configuration, the approved specs, the ADR and the rulebook (the role gate refuses the developer there).
- Code: `rails/hooks/lib/path-table.mjs`, `objects.mjs`, `authority-context.mjs`, `rolhek.mjs` (`loadConfig`), `role-gate-context.mjs`; `scripts/kit/check-docs.mjs`, `codeowners.mjs`, `facts.mjs`.
- Config: `.claude/gates.json` (floor row, `$comment`), `.claude/settings.json` (Edit `ask`), `.github/CODEOWNERS` (generated).
- Docs: spec [padtabel](padtabel.md) (edge case "App adds its own rows" points here; How it works 6 floor), ADR 0079 (revision line at point 1 and 3: the table is `gates.json` plus the optional app file; the floor counts eight paths), `docs/framework.md` R-WORK-05, R-ROLE-01 and R-REPO-03 (the path table is `gates.json` plus `gates.app.json`; an app row with besluit-pr makes work critical), `.claude/rules/core.md` (mirror of R-REPO-03), `docs/nieuwe-app.md` (an own protected path; the exception to "raak `.claude/` niet aan"; on a template update generate CODEOWNERS again), `docs/template-changelog.md`.
- Existing tests (R-TEST-02, with the reason in the PR): the lists with the floor and the real `altijdVragen`/`voorReview` get `.claude/gates.app.json`: `test/rails/check-docs-before-review.test.ts` (`VLOERRIJEN`, `ALTIJD_VRAGEN`), `test/rails/check-docs-maintenance.test.ts` (`ECHTE_ALTIJD_VRAGEN`), `test/rails/path-table-kit.ts` (`VLOER`), `test/rails/check-docs-path-table.test.ts` where it counts the floor, the fixture `test/rails/fixtures/claude-sandbox-workflow/boundaries.json` (`ask` gets `Edit(.claude/gates.app.json)`, like `.claude/settings.json`); test stubs of the base object only if they need `readOptional` in a hook.

## Out of scope

- Other app configuration than the path table (`schrijfrecht`, `testpaden`). Moving `goedkeurders` to the app file, so that `app:init` no longer changes `gates.json`, is a logical follow-up (proposal from a parallel draft spec); it needs a change of `app:init`, `codeowners.mjs` and the role gate readers of `goedkeurders`.
- Enforcing that `.claude/gates.json` changes in an app only through a template merge (`check-core` as a zone): follow-up; now the path check of the merge script refuses such a PR and the owner merges it (safety net, ADR 0093).
- An app file for `.claude/settings.json`: Claude Code knows no shared second project file.
- The path table equivalence test (padtabel/AC-2) stays on the template; app rows can only tighten.

## Test plan

- Unit: AC-1 to AC-3 and AC-9 against `path-table.mjs` and `loadConfig`; AC-4 and AC-6 against `check-docs.mjs` with fixture folders like `test/rails/check-docs-path-table.test.ts`; AC-7 with a fixture repo like `test/hooks/trusted-base-anchor.test.ts`; AC-8 with the role gate and an anchor as in that test; AC-10 as a CLI test like `test/scripts/facts-path.test.ts`; AC-11 against `codeownersTekst` and the CLI; AC-12 with temporary git repos in the shape of `test/scripts/trial-base-fixture.ts`.
- AC-5: the existing tests of role gate, check-docs and facts stay green.

## Open questions

- **OV-1 ✅ decided** — Where the app rows go: `.claude/gates.app.json`, in the floor (recommendation of the main session, accepted in advance by the owner on 2026-11-16).
- **OV-2 ✅ decided** — May an app row relax: no, only add and tighten; an attempt is red in check-docs and does not count when read (recommendation, accepted in advance).
- **OV-3 ✅ decided** — `altijdVragen` and `agent` in an app row: not allowed, so as not to undermine the ask mirror in `.claude/settings.json` and the default `eigenaar` (recommendation of the main session, follows from OV-2).
