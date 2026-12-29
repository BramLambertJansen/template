---
status: approved # #771
namespace: app-agentregels
---

# Own agent instructions of an app

## Goal

An app puts what every session must know about that app in one file of its own, `docs/app.md`, which `CLAUDE.md` imports, so that `CLAUDE.md` and `AGENTS.md` stay the template's, a template update gives no conflict on them and the main session can merge a change of those facts itself.

**Checked against framework §1.** Trigger: the owner's question on 2026-11-17 for a `CLAUDE.md` that an app takes over and extends, and the owner's choices through the question prompt ("App-bestand, nu bouwen", "Agent mag zelf mergen", "docs/app.md met import"). Measured gap: `docs/nieuwe-app.md` forbids an app to touch `AGENTS.md`, `CLAUDE.md` and `.claude/`, so nothing app-specific loads automatically. No new dependency.

## Roles and who sees what

| Role | Does | May not |
|---|---|---|
| every role that gets `CLAUDE.md` | also gets `docs/app.md` in context at session start (Claude Code, through the import) | — |
| main session and developer (in an app) | fill it in after the intake and update it in the PR that changes a fact in it (`facts.mjs pad docs/app.md`: `schrijven vrij`, `besluit agent`) | put a norm in it |
| main session (in an app) | merges a PR that touches only such paths through `pnpm pr:merge` (R-REPO-01) | — |
| owner | approves this PR (`CLAUDE.md`, `docs/framework.md`, scripts) | — |

## The problem

`CLAUDE.md`, `AGENTS.md` and `.claude/` come into an app from the template and are kept up to date through `git merge template/main`. If an app changes them, every template update that touches the same file conflicts. That is why it now says "do not touch them", with the result that an agent in an app has to fetch the goal, the chosen provider, the roles and the concepts of that app from ADRs and code again in every session.

A file under `.claude/` (for example a rule file without `paths`) loads by itself, but always belongs to the code owner: the row `**/.*/**` puts every dot folder on decision `eigenaar` and per column the strictest row wins. The owner wants the agent to be able to keep these facts up to date itself; that is why the file is under `docs/`.

## Design

**Since ADR 0133 (28 December 2026)** the text, the message and the reason of the check on `docs/app.md` in the template are in the spec `old-app-route-removed` (AC-13 and "Texts"); the text stands in `scripts/kit/check-docs.mjs`. `app:init`, its skeleton, `APP_STUB` and the reference section on the app's own agent instructions are gone; an app gets `docs/app.md` from the starter. What the bullets below say about those is history.

- **File and loading.** `docs/app.md`. `CLAUDE.md` gets the line `@docs/app.md` directly below `@AGENTS.md`; Claude Code loads an import together with the file that refers to it (Claude Code documentation, "memory", read on 2026-11-17). The file belongs to what is always needed, so an import fits (R-DOC-04).
- **In the template: a fixed stub.** The target of an import must exist, so the template ships `docs/app.md` with exactly this text:

  ```markdown
  # Template repository

  This repository contains the template. In an app, `pnpm app:init` replaces this file with an outline for describing the app.
  ```

  The template does not change the stub after that: an app rewrites the file, and a later template change would then give a conflict in every app. `check-docs` makes a change visible: without `APP_STUB` changing along it is red, and with `APP_STUB` included the reviewer sees it (edge case below). Predecessor of this shape: `CHANGELOG.md`, which `app:init` also rewrites (spec [release-versie](release-versie.md)).
- **In an app: the skeleton.** `app:init` rewrites the file with exactly this text, with `<App-naam>` filled in; the text is in one place, the function `appAgentregels()` in `scripts/kit/app-init.mjs` (withdrawn):

  ```markdown
  # <App-naam>

  Facts of this app, no rules (those are in `docs/framework.md` and in the app's ADRs in `docs/adr/`). Every session loads this file: keep it short and update it in the PR that changes a fact.

  ## What the app is

  To fill in after the intake: purpose and users in one paragraph.

  ## Provider and host

  No app ADR yet.

  ## Roles

  Registry: `src/shared/roles.ts`; permissions per role: `src/shared/permissions.ts`.

  ## Terms

  None yet.

  ## Own commands and pitfalls

  None yet.
  ```

- **Content.** Only facts of the app: what the app is, provider and host, roles, concepts, own commands and pitfalls (what fails, and why). No copy of the rulebook and no norm: a norm of the app is in an app ADR (framework, introduction) and the file refers to it by its number.
- **Filling in.** `docs/operations/template-app.md` (an app made from the template): the sentence "raak `docs/` … niet aan" gets `docs/app.md` as an exception; after the intake the main session fills in "What the app is" and, once the app ADR exists, "Provider and host"; the heading `The app's own agent instructions` in `docs/app-naslag.md` says what belongs in it and what does not, and refers to `appAgentregels()` for the skeleton. The table of `app:init` gets the row; the table of red checks on a template update gets the row "conflict op `docs/app.md`: houd de versie van de app".
- **Keeping up to date.** New rule R-DOC-11 in `docs/framework.md` §9: "Een app zet wat elke sessie over die app moet weten (doel, provider en host, rollen, begrippen, eigen commando's en valkuilen) als feiten in `docs/app.md`, dat `CLAUDE.md` importeert; in de template is het een vaste stub; het bevat geen norm, wordt gemeten in `pnpm reading-path` (R-DOC-01) en gaat mee in de PR die een van die feiten wijzigt (fw)". The reviewer checks it with the existing question about docs in the same PR (R-WORK-15). The line "Afgedwongen door" of §9 also names the stub of `docs/app.md` under `check-docs`.
- **check-docs, new rule 13** (key `docs:app-md:<…>`, text after `docs/app.md: `; the header comment of `check-docs.mjs` gets the number):
  - in the template (`onderhoud.repository` is in `.claude/gates.json`): `differs from the stub; the template does not change this file (an app rewrites it, spec app-agentregels)`, if the content is not byte-equal to the stub;
  - everywhere: `is missing; CLAUDE.md imports it`, if the file is not tracked while `CLAUDE.md` has the line `@docs/app.md`.

  The stub text is in one place in code (`APP_STUB`, exported from `scripts/kit/app-init.mjs` (withdrawn)); `check-docs` and the tests read it there.
- **Size.** Measure only (the owner's choice): `pnpm reading-path` gets the kind `app` in `SOORTEN` (`{ streefwaarde: 60, eenheid: 'regels', pad: /^docs\/app\.md$/ }`), never red, as R-DOC-01 says for everything outside `AGENTS.md` and `CLAUDE.md`; in R-DOC-01 "rule 60 en skill 200 regels" becomes "rule 60, `docs/app.md` 60 en skill 200 regels". The number is only there. The file counts in every scenario that contains `CLAUDE.md` ("nieuwe-feature" and "lichte-fix").
- **Shrink.** Does not apply: `docs/app.md` is no binding document for R-DOC-07 (`bindend()` in `scripts/kit/norms.mjs` does not name it).
- **Protection.** No change of the path table: `docs/**` has decision `agent` and write `vrij`. So the main session can merge a PR that touches only `docs/app.md` through `pnpm pr:merge`.

## Data changes (with grants)

n/a — no table or migration; the files that are added are under Design.

## Routes and error codes

n/a — no API route, permission or error code.

## Integration

n/a — no external service.

## Copy the shape of

- `scripts/kit/app-init.mjs` (withdrawn) — `appChangelog` and the row for `CHANGELOG.md` in `planAppInit`: a template file that becomes the app's.
- `scripts/kit/check-docs.mjs` — the app rules of the app file of the path table (`APP_TEMPLATE`) for "in the template".
- `test/scripts/app-path-table-merge.test.ts` — the template update in temporary repos.
- `test/scripts/app-init-changelog.test.ts` (withdrawn) — the test on a rewritten file.

## Reuse and UX

No screens. The messages of `check-docs`, the stub and the skeleton are verbatim in the Design. `app:init --dry-run` names `docs/app.md` in its list, in the same form as the other files.

## Acceptance criteria

- **app-agentregels/AC-1** — Withdrawn by ADR 0133 (`app:init` is gone; the starter has its own `docs/app.md`). Was: `planAppInit` on a template copy returns a row for `docs/app.md` with exactly the skeleton from the Design and `<App-naam>` replaced by the given name; `--dry-run` names the path and writes nothing. Test: `test/scripts/app-agentregels-init.test.ts` (withdrawn)
- **app-agentregels/AC-2** — Withdrawn by ADR 0133 (old-app-route-removed/AC-13 holds the comparison now; the text stands in `scripts/kit/check-docs.mjs`). Was: check-docs in the template: green with the stub; with one changed character in `docs/app.md` red with "differs from the stub"; `docs/app.md` in the repo itself is byte-equal to `APP_STUB`. Test: `test/rails/check-docs-app-agent-rules.test.ts`
- **app-agentregels/AC-3** — check-docs in an app (without `onderhoud`): a filled-in file is green; without `docs/app.md` and with `@docs/app.md` in `CLAUDE.md` red with "is missing"; without both green. Test: `test/rails/check-docs-app-agent-rules.test.ts`
- **app-agentregels/AC-4** — Withdrawn by ADR 0133 (no app merges the template; `kit:update` leaves `docs/app.md` alone). Was: In a temporary app repo that starts with the output of `app:init` and in which `docs/app.md` was filled in afterwards: the template changes `CLAUDE.md`, `AGENTS.md` and a file under `.claude/rules/`, and the app runs `git merge template/main`; there is no conflict, `docs/app.md` is unchanged and the three template files have the new content. Test: `test/scripts/app-agentregels-merge.test.ts` (withdrawn)
- **app-agentregels/AC-5** — `CLAUDE.md` has the line `@docs/app.md` outside a code block, and `pnpm reading-path` counts the bytes of `docs/app.md` in "nieuwe-feature" and "lichte-fix" and not in "review"; a `docs/app.md` of 61 lines gives, against a base with at most 60 lines, the message `let op: app: docs/app.md 61 regels, nieuw boven de streefwaarde 60 regels` and exit 0, one of 60 lines does not. Test: `test/rails/app-agent-rules-reading-path.test.ts`
- **app-agentregels/AC-6** — `facts.mjs pad docs/app.md` gives `schrijven vrij` and `besluit agent`. Test: `test/scripts/app-agent-rules-facts.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| The template | the stub loads in every session (three lines) | n/a |
| Existing app with the stub | no message; `app:init` no longer runs there, so the main session writes the skeleton from `appAgentregels()` | n/a |
| The template must change the stub after all | every app gets a one-time conflict on `docs/app.md`; repair: keep the app's version (`docs/nieuwe-app.md`); in the template `APP_STUB` must change in the same PR | n/a |
| Runtime that does not follow `@` imports | does not load the file; R-DOC-11 says where it is | n/a |
| `docs/app.md` names `facts.mjs` | counts as a facts call of the scenario, like the other reading-path files; an unrecognized call makes the total unknown, as now | n/a |
| Explore and Plan subagents | do not get `CLAUDE.md` and so not this file either (Claude Code behaviour) | n/a |

## Also affects

- No risk work and not critical (`facts.mjs pad`: the touched paths are at most `voorReview` with decision `eigenaar`). Protected paths, though: `CLAUDE.md`, `docs/framework.md`, `docs/nieuwe-app.md`, `scripts/kit/check-docs.mjs`, `scripts/kit/app-init.mjs` (withdrawn); the owner approves the PR.
- `CLAUDE.md` changes only with the import line; `AGENTS.md` is not in the diff (the reviewer checks that). `CLAUDE.md` is also in the open PRs #768 and #770, on other lines.
- Code: `scripts/kit/app-init.mjs` (withdrawn), `scripts/kit/check-docs.mjs`, `scripts/kit/reading-path.mjs`.
- Docs: `docs/app.md` (new, the stub), `docs/framework.md` (R-DOC-11 new, R-DOC-01), `docs/nieuwe-app.md`, `docs/template-changelog.md`.
- Existing tests (R-TEST-02, with the reason in the PR): `test/scripts/app-init.test.ts` (withdrawn), `test/scripts/app-init-changelog.test.ts` (withdrawn) and `test/scripts/app-init-template.test.ts` (withdrawn) pin the full list of `planAppInit` and get the row; tests that pin the list or the bytes of a reading-path scenario (`test/rails/leesbudget*.test.ts`, `test/rails/meting-*-leespad.test.ts`) get the file.

## Out of scope

- An own path rule of an app under `.claude/rules/`: only for an app that needs it.
- A pointer in `AGENTS.md` for other runtimes: `AGENTS.md` is at 93 % of its limit and whatever is added must come out net (R-DOC-06); no runtime in use misses the file.
- A check on norm words in `docs/app.md`, or a check that requires an app to have filled in the skeleton: first see what an app puts in it (the trial app).
- Taking the template status out of `AGENTS.md`: PR #770.

## Test plan

- Unit: AC-1 against `planAppInit` and the CLI in `test/scripts/app-agentregels-init.test.ts` (withdrawn); AC-2 and AC-3 with fixture folders in `test/rails/check-docs-app-agent-rules.test.ts`; AC-4 with temporary git repos in `test/scripts/app-agentregels-merge.test.ts` (withdrawn); AC-5 in `test/rails/app-agent-rules-reading-path.test.ts`; AC-6 in `test/scripts/app-agent-rules-facts.test.ts`. In AC-4 the app history has the template commit with the stub as an ancestor, as after the link-up.
- R-DOC-11 and R-DOC-01 in the rulebook: the reviewer checks the text (R-WORK-15); no test on doc text.
- Regression, not a criterion of its own: the mandatory job `check:new-resource` runs `app:init` with the skeleton and then `gate:fast` (`scripts/kit/run-trial.mjs`).
- Order: no risk work, so the developer writes the tests first.

## Open questions

- **OV-1 ✅ decided** — Shape of the app layer: one app-owned file that always loads, next to the shared `CLAUDE.md` (owner, question prompt 2026-11-17).
- **OV-2 ✅ decided** — Size: measure only against 60 lines, no hard limit (owner, question prompt 2026-11-17).
- **OV-3 ✅ decided** — The agent may merge a change itself; hence `docs/app.md` with an import instead of a file under `.claude/` (owner, question prompt 2026-11-17).
