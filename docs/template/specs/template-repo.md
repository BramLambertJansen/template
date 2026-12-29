---
status: approved # #747
namespace: template-repo
---

# The template repo from the configuration

## Goal

Which repository is the template is stated in one place in the configuration (`template.repository` in `.claude/gates.json`) instead of hard-coded in three files with code, so that a fork of the template adjusts one line of configuration (plus the literal allow rule in `.claude/settings.json`, which AC-11 binds to it) and every app receives the value through the template update.

**Check against framework §1.** Trigger: the order the owner approved on 2026-11-15 ("prima volgorde - ga door"), step 1 "app-configuratie naast templateconfiguratie", and the line "Out of scope" of spec [template-update](template-update.md). No new dependency. Part 2 of that step, the path-table extension of an app, is in spec `app-padtabel` (separate PR); the two are independent.

## Roles and who sees what

No change: no route, permission or screen. It affects what the role gate, `check-core`, `check:migrations` and `pnpm app:init` see as the template repo (`pnpm docs:status` was withdrawn by ADR 0095).

## The problem

The template repo is written literally in code:

- `scripts/kit/check-core.mjs:21` `TEMPLATE_URL` (the fetch of `template/main` in `check-core`; `check-migrations.mjs` imports it);
- `rails/hooks/lib/task-authority.mjs:5` `TEMPLATE_REPOSITORY` (the target of a lesson in an app, and "am I the template" in `rolhek.mjs`, `built-evidence.mjs` and `functional-ui.mjs`);
- `scripts/kit/app-init.mjs:25` (withdrawn) (the onderhoud line that `app:init` removes) and `:74` (the provenance line in the README).

The only value in configuration, `onderhoud.repository`, is removed by `app:init` in an app (ADR 0045 point 8), so an app cannot use it. A fork of the template now has to change code with decision-PR paths.

## Design

- **Key.** `.claude/gates.json` gets `"template": { "repository": "<owner>/<repo>" }`, with the same form and the same regular expression as `onderhoud` (`onderhoudVan`, `rails/hooks/lib/role-gate.mjs:79`). The key is on its own line that does not border the onderhoud line: that line disappears in an app, and a change to a neighboring line would then give a conflict at every template update. `app:init` leaves it in place.
- **Two meanings stay separate.** `onderhoud.repository` stays the marker "this is the template" where only its presence counts (`check-migrations.mjs` `isTemplate`, `run-trial.mjs`) and maintenance mode (R-ROLE-02); `template.repository` is the identity of the template, also in an app. A check that tests only for presence never switches to `template`, because then every app would pass for the template.
- **Form.** `templateVan(found)` next to `onderhoudVan`, both in `rails/hooks/lib/path-table.mjs` (a module without the rest of the role gate, so that `check-core` and `app-init` load it separately; `rolhek.mjs` re-exports them): missing returns `undefined`, any other form throws. `loadConfig` sets `config.template` (`{ repository }` or `undefined`). `check-docs` checks the form (`docs:gates:template`), demands the key, and demands that `onderhoud.repository`, if present, equals `template.repository` (`docs:gates:template-onderhoud`).
- **Readers, each from a trusted source:**
  - Role gate, target of a lesson (`rolhek.mjs` at `leerpuntAfwijking`): `ctx.config.template?.repository`. In a hook the configuration comes from the anchor (`role-gate-context.mjs` `configuratie`). If the key is missing, every `gh issue create` of the main session is ask with the reason `template.repository ontbreekt in .claude/gates.json`.
  - Role gate, the notice for core UI (`rolhek.mjs` at `isCoreUiSource`): `ctx.authority?.repository` equal to `ctx.config.template?.repository`; missing counts as unequal.
  - *(withdrawn by ADR 0095)* `built-evidence.mjs` `approvedBefore`: the value from `authority.trusted('.claude/gates.json')` (anchor or `origin/main`, never the worktree, because it decides on an approval); missing or unreadable counts as "not the template".
  - `functional-ui.mjs` `functionalUiReason` has no caller (no code, no test); the function and its helpers `invalidUiPath` and `isUiSource`, used only there, are dropped, instead of extending a dead function.
  - `check-core.mjs`: first `isTemplateRepo` (onderhoud equal to `REPO`: the check is off, also without a valid `template` key); then the URL from the pure function `templateUrl(gatesJson)` → `https://github.com/<template.repository>.git`, on the `gates.json` the script already reads (in `guard.yml` the checkout of `BASE_SHA`). If the key is missing or wrong, the check is red with `✗ check-core: template.repository is missing or invalid in .claude/gates.json` and the annotation `::error title=check-core::template.repository is missing or invalid`. `isTemplateRepo` stays on `onderhoud`.
  - One parser: `check-core.mjs`, `check-migrations.mjs`, `check-docs.mjs` and `app-init.mjs` use `templateVan` from `path-table.mjs` (directly or through `rolhek.mjs`).
  - `check-migrations.mjs`: only when the template is really needed (an older added migration in an app, without a local `template/main`), it reads the URL from `git show origin/main:.claude/gates.json`, not from the worktree: the worktree comes from the PR. If the key is missing there, the check is red with the reason.
  - `app-init.mjs`: reads `template.repository` from the `gates.json` of the fresh copy. It removes the onderhoud line if it is exactly `"onderhoud": { "repository": "<template.repository>" },` (otherwise the existing error), and writes the provenance line of the README with that value. If the key is missing, `app:init` stops with `.claude/gates.json: template.repository is missing`.
- **Gone:** `TEMPLATE_REPOSITORY` (`task-authority.mjs`) and the fixed `TEMPLATE_URL` (`check-core.mjs`). No literal template repo remains in `rails/` or `scripts/kit/`.
- **Stays literal:** the allow rule `Bash(gh issue create --repo <repo> --label leerpunt *)` in `.claude/settings.json` (settings read no configuration); `test/rails/lesson-settings.test.ts` binds it to `template.repository`. The startup commands in `docs/nieuwe-app.md` and `START-NIEUWE-APP.md` run before there is a repo and stay literal.
- **No network added, no node_modules added:** all readers use only `node:` imports and `JSON.parse`.

## Data changes (with grants)

n/a — no database and no migration; the design above names the changed configuration.

## Routes and error codes

n/a — no API route; only hooks, scripts and CI.

## Integration

n/a — no external service.

## Copy the shape of

- `rails/hooks/lib/role-gate.mjs` `onderhoudVan` and `scripts/kit/check-docs.mjs` `onderhoudViolations` for `templateVan` and its check.
- `scripts/kit/check-migrations.mjs` for `git show origin/main:<bestand>` with a clear red message.

## Reuse and UX

No screens. Messages verbatim:

- check-docs: `.claude/gates.json: template is not { "repository": "<owner>/<repo>" }`; `.claude/gates.json: template is missing`; `.claude/gates.json: onderhoud.repository (<a>) differs from template.repository (<b>)`.
- role gate: `gh issue create outside the lesson form: template.repository is missing from .claude/gates.json (ADR 0059)`.
- check-core: `✗ check-core: template.repository is missing or invalid in .claude/gates.json`.
- check-migrations: `template.repository is missing or invalid in origin/main:.claude/gates.json`.
- app-init: `.claude/gates.json: template.repository is missing`.

## Acceptance criteria

- **template-repo/AC-1** — `templateVan`: missing returns `undefined`; `{ "repository": "a/b" }` returns `{ repository: 'a/b' }`; any other form (extra key, no text, no `owner/repo`) throws. `loadConfig` sets `config.template`. Test: `test/rails/template-repo.test.ts`
- **template-repo/AC-2** — check-docs on `.claude/gates.json`: without `template` red (`is missing`); wrong form red; `onderhoud.repository` different from `template.repository` red; the real `gates.json` green. Test: `test/rails/template-repo.test.ts`
- **template-repo/AC-3** — Role gate, main session, `gh issue create --repo <x> --label leerpunt …`: with `template.repository` = x and without `onderhoud` (an app) no ask; with another repo ask; without `template` ask with the reason from Reuse and UX. Test: `test/hooks/template-repo-role-gate.test.ts`
- **template-repo/AC-4** — Role gate, core-UI notice: if origin equals `template.repository`, no question and no refusal, and the notice `<pad>: functional UI (ADR 0056): no prior decision; new behavior starts from a brief in the PR, a new component in the kit from a spec, a limited fix from neither (ADR 0128); the owner reviews it in the PR`; another origin or a missing key does not give the notice. Test: `test/hooks/template-repo-role-gate.test.ts`
- **template-repo/AC-5** — Withdrawn by ADR 0095 (`approvedBefore` disappeared with `docs:status`). Was: `approvedBefore` with UI approval: approval only if `authority.repository` equals `template.repository` from `authority.trusted('.claude/gates.json')`; if the key is only in the worktree (not in the trusted source), no approval.
- **template-repo/AC-6** — `functionalUiReason`, `invalidUiPath` and `isUiSource` no longer exist in `rails/hooks/lib/functional-ui.mjs`; the other exports (`isCoreUiSource`, `isUiTest`, `testChangeRisk`) are unchanged; `isFunctionalUiSpec` was dropped as dead code (english-conversion-expand, D11). Test: `test/rails/template-repo.test.ts`
- **template-repo/AC-7** — `templateUrl(gatesJson)` returns `https://github.com/<template.repository>.git` and throws without a valid key; check-core fetches the template from that URL and is red with message and annotation without a valid key. In the template (onderhoud equal to `REPO`) it stays off, also without a valid `template` key. Test: `test/scripts/template-repo-check-core.test.ts`
- **template-repo/AC-8** — check-migrations, app, older added migration, no local template ref: the URL comes from `origin/main:.claude/gates.json`, also when the worktree has a different `template.repository`; without a key on `origin/main` red with the message. The exception for the template stays on `onderhoud` (an app with `template` but without `onderhoud` is not a template). Test: `test/rails/template-repo-check-migrations.test.ts`
- **template-repo/AC-9** — Withdrawn by ADR 0133 (`app:init` is gone). Was: `app:init`: the `template` line stays, the onderhoud line with the same repo goes, the README line names `template.repository`; with another repo in `template` (a fork) everything follows that repo; without `template` it stops with the message. Test: `test/scripts/template-repo-app-init.test.ts`
- **template-repo/AC-10** — No `TEMPLATE_REPOSITORY` or `TEMPLATE_URL` left in `rails/` and `scripts/`, and the value of `template.repository` (read from `.claude/gates.json`, not literally in the test) does not occur in the files under `rails/` and `scripts/kit/`. Test: `test/rails/template-repo.test.ts`
- **template-repo/AC-11** — `test/rails/lesson-settings.test.ts`: the allow rule names `template.repository`. Test: `test/rails/lesson-settings.test.ts`

## Edge cases

| Situation | Behavior | Error code |
|---|---|---|
| Fork of the template | one line in `gates.json`; check-core, lesson, app:init follow | n/a |
| App without `template` (old copy) | lesson ask, check-core red with message, no silently wrong target | n/a |
| First template update of an app from before this version | check:migrations reads `origin/main`, where the key is still missing: with an older template migration it is red. No apps exist yet (the trial app follows); the "When updating" note in `docs/template-changelog.md` says that such an app first adds the key in its own PR | n/a |
| PR changes `template.repository` | `gates.json` is altijdVragen/besluit-pr; check-migrations reads `origin/main`; the role gate reads the anchor | n/a |
| Capitals in the repo name | comparisons as now: check-core and the lesson target case-insensitive, the core-UI notice exact (`approvedBefore` was withdrawn by ADR 0095) | n/a |

## Also affects

- Risk work (the role gate and a trust boundary): separate tester; critical (`rails/hooks/**`, `.claude/gates.json`): the owner approves the PR.
- Code: `rails/hooks/lib/role-gate.mjs`, `task-authority.mjs`, `built-evidence.mjs`, `functional-ui.mjs`; `scripts/kit/check-core.mjs`, `check-migrations.mjs`, `check-docs.mjs`, `app-init.mjs`.
- Config: `.claude/gates.json` (`template`, `$comment`).
- Docs: `docs/framework.md` R-ROLE-07, ADR 0040 (revision line: no fixed template URL anymore), spec `template-update` (`:27` the fetch comes from `template.repository` on `origin/main`; the recognition of the template stays `onderhoud`), spec `leerlus` (`:38`, `:98`: the lesson target in an app is `template.repository`), `docs/nieuwe-app.md` (a fork adjusts `template.repository` and the allow rule; `:482` `git remote add template` names the repo literally and stays a startup step), `docs/template-changelog.md` (with the "When updating" note from Edge cases).
- `.claude/skills/opleveren/SKILL.md` (withdrawn) names the lesson target in an app literally; the agent's sandbox cannot write `.claude/skills/`, so the owner adjusts that line (stated in the PR).
- Notice text of AC-4 since ADR 0128: `rails/hooks/lib/role-gate.mjs`; existing tests that change are `test/hooks/functional-ui-role.test.ts` and `test/hooks/template-repo-role-gate.test.ts` (search: `git grep -n -F 'scope are judged in CI'`).
- Existing tests (R-TEST-02, with the reason in the PR): `test/hooks/role-gate-lesson.test.ts`, `test/hooks/functional-ui-role.test.ts`, `test/rails/lesson-settings.test.ts` (the export disappears), `test/scripts/app-init.test.ts` (withdrawn) (the onderhoud line and the README line come from the configuration), and every test that runs check-docs or `app:init` on a fixture `gates.json` without `template` (among others `test/scripts/trial-base-fixture.ts`; `test/rails/fixtures/path-table/gates-30cc352.json` is a frozen fixture and stays, the test that runs check-docs on it then expects the message `template ontbreekt` in addition).

## Out of scope

- The path-table extension of an app (spec `app-padtabel` (separate PR)).
- `goedkeurders` in `.claude/gates.json` is changed in the app by `app:init`; that is the same kind of conflict at a template update, but one line that rarely changes. Follow-up if it pinches in the trial app.
- Comments in `.github/workflows/guard.yml` and `leerpunt.yml` that name `onderhoud.repository` stay correct (those checks stay on `onderhoud`).

## Test plan

- Unit: AC-1, AC-2 against `rolhek.mjs` and `check-docs.mjs`; AC-3, AC-4 with `decide` and a loaded configuration; AC-5 with a fake `authority`; AC-6 with an import of the module; AC-7 against `templateUrl` and `isTemplateRepo`; AC-8 with a fixture repo like `test/rails/check-migrations-order.test.ts`; AC-9 with `planAppInit` on a fixture; AC-10 with `git grep` in a test; AC-11 the existing test converted.

## Open questions

- **OV-1 ✅ decided** — Where the template repo is stated: in `.claude/gates.json` as `template.repository` (recommendation of the main session, accepted in advance by the owner on 2026-11-16).
- **OV-2 ✅ decided** — `functionalUiReason` without a caller: delete instead of extend (finding of the spec review; recommendation of the main session, accepted in advance).
