---
status: approved
namespace: old-app-route-removed
template: mini
---

# The old way to make an app goes away

Route: ultra (`.github/**`, the rulebook, the required check `check:new-resource`, the check of the ruleset). Decision: [ADR 0133](../adr/0133-apps-only-from-the-starter.md). The owner approved the removal on 27 December 2026, on one
condition: what still protects something moves first, and nothing is lost silently. No app of the old route exists (`docs/operations/template-app.md`).
The mini template fits: no migration, no roles or RLS model and no `security definer`.

## Goal

An app starts only from a release of the starter. Everything that only served an app made from a clone of the template goes. Two protections move first: the trial copy of `check:new-resource` and the read-only check of the ruleset.

### What goes, what stays, what moves first

| Part | What happens | PR |
|---|---|---|
| Trial copy of `check:new-resource` (`draai-proef.mjs`, `proef-kopie.mjs`, `check-new-resource.mjs`) | **Moves first**: from a renamed clone to the assembled starter. The name, the three parts and the job in CI stay | 1 |
| `repo-instellingen --controleer`: the only code that compares the live ruleset and settings with what we want | **Moves first**: PR 2 copies its texts and helpers into `scripts/kit/ruleset-controle.mjs`, with a command line. The old half works until PR 3 removes it | 2, 3 |
| `docs/operations/template-app.md` | Goes, after its parts have moved: see the next table | 2, 3 |
| `koppel` and `repo-instellingen` in `nieuwe-app.mjs` | Goes. The settings of a new app are in `docs/nieuwe-app.md` already, with `gh` | 3 |
| `template-status.mjs`, `pnpm template:status` | Goes. An app has `kit:update` and `.kit/release-notes.md`. The template half goes too: `docs/operations/kit-release.md` has the tag step, `starter:release` reads the tag from GitHub, and the waiting fragments are the files in `docs/template-changelog.d/` | 4 |
| `app-init.mjs`, `pnpm app:init`; in `check-docs.mjs` the import of `APP_STUB` | Goes. The fixed text moves to `check-docs.mjs` and the comparison stays: every session loads `docs/app.md` and `docs/**` lands without the owner, `check-docs.mjs` does not (found by the security review, 28 December 2026). That the file exists when `CLAUDE.md` imports it stays checked too | 5 |
| `preflight`, `poorten` and `db-bewijs` in `nieuwe-app.mjs`; `START-NIEUWE-APP.md`, `docs/nieuwe-app.md` | Stay: the start from the starter uses them | – |
| `scripts/github-ruleset.sh`, `ruleset-controle.mjs`, `doctor.sh`, `bootstrap.sh` | Stay: the template itself uses them (R-REPO-02) | – |
| `docs/app-naslag.md` | Stays: `README.md` and `docs/nieuwe-app.md` link to it. Only its section on the app's own agent instructions goes | 5 |
| `template-release.mjs`, `docs/template-changelog.md` and its fragments, check-docs rule 19 | Stay: `starter-release-notes.mjs` and `starter:release` read them | – |
| `new-resource.mjs` and its templates, `trial-copy.mjs` | Stay: the first ships in the starter, the second serves the skill trials | – |
| `check-core`, `guard.yml`, and the branches "in an app" in scripts and guards | Stay for now, see OV-1 | – |

**`template-app.md` per section**

| Section | Where it goes |
|---|---|
| 5.1, 5.2, 6.1 | Dropped: linking, renaming and the first push exist only on the old route. `github-ruleset.sh` itself says what `--zonder-codeql` does not change |
| 6.2, writing the settings | Dropped; the list of settings goes to `docs/app-naslag.md` (PR 2) |
| 6.2, ruleset with the list of required checks, and the check after it | `docs/app-naslag.md` (PR 2) |
| 6.2, who merges | Dropped: R-REPO-01 and `docs/operations/agent-doorloop.md` say it. Only the sentence on `leerpunt.accounts` stands nowhere else: a fork sets the id and the login of its owner. It goes with the fork sentence to `docs/app-naslag.md` (PR 2) |
| 6.2, what the API refuses | In the texts per finding of `ruleset-controle.mjs` (PR 2) |
| Update, steps 1 to 9 | Dropped: `kit:update` replaces them |
| Update, step 10 (when the ruleset changes) | `docs/app-naslag.md` (PR 2) |
| Red checks: an own migration in `check:migrations`, all `check:snapshot` rows, the paragraph on rows that the comparison does not see, and from "Fout → oorzaak" the row on `permission denied for database` | `docs/operations/testuitvoering.md`, new section "A red check on a migration" (PR 3), without the words on a template update; the row on names of the kit says what holds in the template and what in an app |
| Red checks: a template migration, `check-core`, `CODEOWNERS`, `docs/app.md`, `gates.app.json` | Dropped: they come only from merging the template into an app |
| ADR numbering, "Fout → oorzaak" | Dropped: ADR 0089 and `docs/operations/agent-doorloop.md` hold the first; the other rows of the second are about the old route or repeat what `doctor.sh` and `preflight` print |

`scripts/check-snapshot.sh` sends the reader to two places in `docs/nieuwe-app.md`: "Een template-update binnenhalen" and the error table. Both stay and get a link to the new section, so the shell text, its cut in `starter-overlays.mjs` and the tests on both do not change.

**What the trial no longer proves.** That generated code passes `ratchet`, `check:schillen` and the other checks that only the template has. The starter does not ship them, so no app meets them. In return the trial now runs the checks an app does have. The cage tests run as before: the job already installs the cage.

Out of scope: `rails/hooks/**`, `starter/hooks/**`, existing files in `test/hooks/**`, `src/core/**` except the comment in `template-version.ts`, and the text of the starter except one comment in `starter/github/CODEOWNERS`.

## Roles and who sees what

No users or permissions of an app. The owner lands every PR and is the only one who changes a live ruleset or setting. Nobody needs to do anything in an app from the starter.

## Routes and error codes

n/a — no API route. Exit codes: 0 green, 1 a finding or failure, 2 wrong usage.

## Copy the shape of

- `test/scripts/starter-generator.test.ts` — assembling with `assemble(root, { trial: true })` and running the generator there.
- `test/scripts/proef-fixture.ts` — the small source repo; it gets a small `.kit/starter.json` and `starter/`. See `test/scripts/starter-assemble.test.ts` for the smallest manifest that assembles.
- `scripts/kit/nieuwe-app.mjs` — `BEVINDING_TEKST`, `meldBevindingen`, `leesRequiredChecks` and `githubRepo`: copied in PR 2. `githubRepo` also stays in the old file: `preflight` uses it, and that file may import only `node:` modules. `scripts/kit/ruleset-controle.mjs` also keeps to `node:` modules (nieuwe-app-script/AC-19) and reads `requiredChecks` with its own helpers: `test/scripts/veld-module.test.ts` forbids a second `veld`.

## Acceptance criteria

That something is gone gets no criterion and no lasting test (ADR 0100): each PR shows it once with the search under "Proof per PR".

**PR 1, the trial copy**

- **old-app-route-removed/AC-1** — Given a small source with a manifest, when the check runs, then the generator and after it every script run once in exactly one copy, in that order. The copy has the `package.json` of `starter/` and `.kit/owned.json`, and has no file that the manifest leaves out. The run ends with exit 0 and `check:new-resource: time-entries passes the fast checks of the starter`. Test: `test/scripts/trial-in-starter.test.ts`
- **old-app-route-removed/AC-2** — Given a script that needs a file which exists only in the template, then it succeeds in the source, and the check ends with exit 1 and `✗ check:new-resource: <script> fails after new:resource in the starter` (lesson #334). Test: `test/scripts/trial-in-starter.test.ts`
- **old-app-route-removed/AC-3** — Given a generator step that writes a file which turns a script red, then the check ends with exit 1 and the message of AC-2, and a later script does not run. Test: `test/scripts/trial-in-starter.test.ts`
- **old-app-route-removed/AC-4** — Given a manifest that names a missing file, then the check ends with exit 1 and `✗ check:new-resource: the starter cannot be assembled: <reason>`; no generator and no script runs, and no copy is left behind. Test: `test/scripts/trial-in-starter.test.ts`
- **old-app-route-removed/AC-5** — The list of scripts of the trial equals the matrix of job `fast` in `starter/github/workflows/ci.yml`, in both directions, and each is a script in `starter/package.json`. Test: `test/scripts/trial-in-starter.test.ts`
- **old-app-route-removed/AC-6** — The part `checks` runs every script of AC-5 except `test:unit`; `test-1` and `test-2` each run one half of `test:unit`. The last line of a green part is `check:new-resource (<part>): time-entries passes part <part> of the fast checks of the starter`. Test: `test/scripts/trial-in-starter.test.ts`
- **old-app-route-removed/AC-14** — Given a red `typecheck` in the trial, then `scripts/kit/ci-cause.mjs` finds the TypeScript errors in the output that the check really wrote (it looks for `: typecheck fails after`). Test: `test/scripts/trial-in-starter.test.ts`
- **old-app-route-removed/AC-7** — `starter/package.json` and `package.json` hold the same packages with the same versions, in both directions, and the starter ships the `pnpm-lock.yaml` of the template, so the linked `node_modules` is what an app installs. Test: `test/scripts/trial-in-starter.test.ts`

**PR 2, the check of the ruleset**

- **old-app-route-removed/AC-8** — Given a `gh` stub whose ruleset and settings are right, when `node scripts/kit/ruleset-controle.mjs` runs, then it prints the two green lines under "Texts" and ends with exit 0. Every `gh` call goes to github.com, whatever `GH_HOST` says. Test: `test/scripts/ruleset-check-cli.test.ts`
- **old-app-route-removed/AC-9** — Given one deviation per finding code, also several at once, then each finding gives a line `✗ <code>: <what>` with a line `→ <repair>` below it, and the exit code is 1. The ruleset and the settings are both always checked. Test: `test/scripts/ruleset-check-cli.test.ts`
- **old-app-route-removed/AC-10** — The repository comes from `remote.origin.url`. Given an origin that is no GitHub repository (another host, or an owner or name with other characters than GitHub allows), or a `.claude/decisions.json` without a filled `requiredChecks`, then exit 1 with the text under "Texts" and no `gh` call. Given any argument, then exit 2 with the usage line and no `gh` call. Test: `test/scripts/ruleset-check-cli.test.ts`
- **old-app-route-removed/AC-11** — In every case of AC-8 and AC-9 each `gh` call is `api <endpoint>`, without a method, field or input flag. Test: `test/scripts/ruleset-check-cli.test.ts`
- **old-app-route-removed/AC-12** — The section "Ruleset and repo settings" of `docs/app-naslag.md` names exactly the required checks of the payload of `scripts/github-ruleset.sh`. Test: `test/scripts/github-ruleset.test.ts`

**PR 5, `docs/app.md`**

- **old-app-route-removed/AC-13** — Given a `CLAUDE.md` that imports `docs/app.md`, then check-docs in the template is green with the text under "Texts", reports `docs:app-md:` with "differs from the fixed text" for any other text, and reports `docs:app-md:` when the file is missing. Test: `test/rails/check-docs-app-agentregels.test.ts`

## Reuse and UX

- Existing components: n/a — no screen.
- States per screen: n/a — no screen.
- Focus order and keyboard: n/a — no screen.
- All visible text: below, verbatim.

### How the trial works (PR 1)

1. Stop as today when `node_modules` is missing. `.claude/gates.json` is no longer read, and there is no branch "in an app".
2. Make the folder with the prefix `new-resource-` and call `assemble(<folder>, { trial: true, repo: <source> })`. It reads the files on disk, so uncommitted work takes part. Files that git ignores and that lie in a folder of the manifest are copied too; CI has a clean checkout, so there are none.
3. Link `node_modules`, `git init`, commit, and point `origin/main` at that commit: `check:migrations` compares with it. The link to the history of the source (lesson #363) goes with the only test that needed it.
4. Run `genereer` as it is, then the scripts of AC-5 with `script()`. The cleanup, the signals, `--bewaar`, the clean git environment and "never `pnpm`" stay as in een-proefkopie/AC-7 and AC-8.
5. In `ci.yml` only comments change: "app:init" becomes "the assembled starter". `fetch-depth: 0` stays (ci-in-delen/AC-6), and so does the docs-only lane.

Tried on 27 December 2026 in a scratch folder: the starter assembles, `new:resource` runs in it with a linked `node_modules`, and `check:layers`, `check:secdef`, `check:migrations`, `check:catalogus`, `format:check`, `typecheck`, `lint`, `build` and `test:unit` (423 files) are green after it.

### Texts

**`ruleset-controle.mjs`** (PR 2). The texts per finding are those of `BEVINDING_TEKST`. Where a repair names `docs/nieuwe-app.md`, it names `docs/app-naslag.md`. The repair for a setting becomes `the owner sets it on GitHub (docs/app-naslag.md, "Ruleset and repo settings")`, and the one for an unreadable answer `check that gh is installed, gh auth status and your admin access to the repo, then run again; if it persists, ask the owner`.

```text
✓ ruleset: ruleset main of <owner>/<repo> equal to scripts/github-ruleset.sh
✓ settings: repo settings of <owner>/<repo> equal to docs/app-naslag.md
✗ ruleset-controle: origin is no GitHub repository
✗ ruleset-controle: .claude/decisions.json: requiredChecks is missing or empty
Usage: node scripts/kit/ruleset-controle.mjs
```

**`docs/app-naslag.md`, new section "Ruleset and repo settings"** (PR 2): the paragraph "Ruleset on `main` (owner step)" with its list; the owner's command `scripts/github-ruleset.sh BramLambertJansen/template`; the check above; the settings it compares; that an added check goes into the ruleset after the landing, and a removed one before it; and the sentences on a fork: `template.repository`, `leerpunt.accounts`, `pnpm issue:leerpunt`, ADR 0101.

**`docs/framework.md`** (`kit:update` without `pnpm`, because the template has no such script and `check-docs` checks that):

- PR 3, R-LAYER-01, also in `.claude/rules/core.md`: "in an app only through a template merge" becomes "in an app only through `kit:update`". The first line under "How" there becomes "Core updates in an app through `kit:update` (R-LAYER-01);". R-ARCH-07 stays with `check-core` (OV-1).
- PR 3, R-REPO-04: "An app starts from a release of the starter and takes over a newer one with `kit:update`, through a PR (0133); normal PRs squash (0040)".
- PR 3, "Template updates to an app": "An app takes over a newer kit with `kit:update` on a branch through a PR (R-REPO-04), which also brings the release notes;" (no path: that file exists only in an app, and check-docs checks paths) and then the existing part on lessons.
- PR 5, R-PROV-04: `app:init` becomes `check:new-resource`; the same in step 3 of the major checklist in `.github/pull_request_template.md`.

**`.github/ISSUE_TEMPLATE/leerpunt.yml`**, `template_sha` (PR 3, with `test/rails/leerpunt-sjabloon.test.ts`): "The commit in .kit/owned.json of the app, or unknown for a trial; in the template itself: HEAD."

**`docs/app.md`** (PR 5): "This repository contains the template. An app from the starter has its own `docs/app.md`."

### Order of building

| PR | Content | Needs | Undo alone |
|---|---|---|---|
| 1 | This spec, ADR 0133 with the `Revised:` lines, the trial copy | – | The code: yes, while PR 5 has not landed. The spec and the ADR stay once a later PR has landed |
| 2 | The check of the ruleset with its page section | 1 (the spec) | Yes, while PR 3 has not landed |
| 3 | `koppel`, `repo-instellingen`, `template-app.md`, and the links to that page | 2 | Yes, while PR 4 and 5 have not landed: the page names their commands |
| 4 | `template:status` | 3 | Yes |
| 5 | `app:init`, the stub, the remaining mentions | 1, 3, OV-2 | Yes |

Parts 4 and 5 land in one pull request (28 December 2026): both only remove, their tests touch the same files, and the owner lands once less. Each PR leaves `main` green, so the work can stop after any of them. PR 3, 4 and 5 each get a changelog fragment that says an app from the starter has nothing to do.

### Criteria and tests that change

A withdrawn criterion gets `Withdrawn by ADR 0133 (<reason>). Was: …` in the PR that removes its last test (main session). Deleting tests needs the owner (R-TEST-02): landing the PR is that approval, and the PR lists them.

| PR | Withdrawn | Rewritten | Test files |
|---|---|---|---|
| 1 | een-proefkopie/AC-1 to AC-6, AC-11, AC-12 | een-proefkopie/AC-8 (d: without `kopie()` alone, which is gone; f: only `node_modules`), AC-13 (the new function names); ci-in-delen/AC-1 (its source test no longer pins `snelleGates()`) and AC-6 (last line) | Delete `check-app-init.test.ts` after its cases of AC-7, AC-8 and AC-13 are in `een-proefkopie.test.ts`. Change `een-proefkopie`, `proef-kopie`, `proef-fixture.ts`, `ci-in-delen`, the `draai-proef` row in `gates-key-readers`, and the entry of the deleted file in `eslint-suppressions.json` |
| 2 | – | leerlus-bewijs/AC-15 (the page) | `github-ruleset.test.ts` and `leerpunt-bijwerken-docs.test.ts` read the new place. `ruleset-controle.test.ts` keeps all its titles: two are in `.kit/floor.json` |
| 3 | nieuwe-app-script/AC-3, AC-4, AC-9, AC-10 | nieuwe-app-script/AC-1, AC-2, AC-5, AC-15 (without the two subcommands) | Delete `nieuwe-app-koppel` and `nieuwe-app-repo-instellingen`. Change `nieuwe-app`, `nieuwe-app-kit.ts`, `nieuwe-app-script-docs`, `new-app-from-starter`, `workflow-push-docs` (step 8 goes; ADR 0093 and section 4.1 hold it), `leerpunt-sjabloon` and `expand-cli`: its comparison with the word table becomes "every word pair in the script is in the table", because the table does not change (OV-2) |
| 4 | template-release/AC-4, AC-6 to AC-9; toolchain-bewaking/AC-11 | – | Delete `template-status` and `template-status-vooraf`. Change `template-release-kit.ts`, `expand-kit` and `expand-config` |
| 5 | app-agentregels/AC-1, AC-2, AC-4; release-versie/AC-4, AC-5; template-repo/AC-9; english-part-tests-retired/AC-21 | app-agentregels/AC-3 (without the skeleton); github-front/AC-10 (only the README of the template) | In `nieuwe-app.test.ts` the case "the slug rule equals that of app-init" goes, with the comment above `SLUG` in `nieuwe-app.mjs`; the case before it guards the rule with fixed valid and invalid slugs. Delete `app-init`, `app-init-changelog`, `app-init-template`, `template-repo-app-init`, `app-agentregels-init`, `app-agentregels-merge` and their helper `app-agentregels-kit.ts`. Change `template-release` (two cases of an unreadable `gates.json` come over from `template-status`), `check-docs-app-agentregels`, `check-docs-changelog-fragment`, `github-front`, `nieuwe-app-script-docs` (the removed reference section may not come back), `language-detector` (two README headings that only `app-init.mjs` read), `expand-kit`, `expand-cli` and `expand-config` |

**The keyword audit.** `parser-keywords-forms.test.ts` wants every word of `fixtures/english-conversion/parser-keywords-recall.json` in its file, and pins the number of files and words. So the row of a script, or the words that leave it, go in the same PR, with both numbers and, where needed, its list `ALSO_ENGLISH`: `draai-proef` (PR 1), the words of the two subcommands in `nieuwe-app` (PR 3), `template-status` (PR 4), `app-init` (PR 5).

A criterion of `english-conversion-expand` stays: only its cases for a removed script go. Before a file goes, compare its titles with `.kit/floor.json`; today none of the deleted files is in it.

### Proof per PR

- `pnpm check:new-resource` green in CI in all three parts (PR 1). In the PR body of PR 1: one temporary commit with a unit test that passes only in the template turns the check red.
- `git grep` for the names that the PR removes, with every hit outside the list below fixed in that PR, comments in tests included. These hits stay:
  - history: `docs/template/**`, `docs/plans/**`, `docs/roadmap*.md`, `docs/template-changelog.md`, `docs/english-conversion.md`;
  - data: files under `fixtures/` (except the audit above), `.kit/rename-map.json`, and names used only as a sample in `test/hooks/hard-core-rows.ts` and `test/rails/check-docs-drift-fragment.test.ts`;
  - `docs/glossary.md` and `.kit/parser-dutch-words.json`, which follow the word table in `bilingual.mjs`;
  - `rails/hooks/lib/` (`bilingual.mjs`, and comments in `padtabel.mjs` and `rolhek.mjs`) and `test/hooks/**`: see OV-2;
  - "template merge" in `check-core`, `check:migrations` and their tests: see OV-1.
- A living spec that names a deleted file as a path: `pnpm ratchet` shows it; correct the text in that PR.
- `node scripts/kit/parser-keywords.mjs --write` after each removed script; `.kit/baseline.json` only through its own command.

### Risks

- **The trial looks green but runs less.** AC-5 ties its list to the CI of the starter. The red run in the PR body shows that it can fail.
- **A test that passes only in the template.** One that fails in the copy would fail in an app too: that is a finding, not a reason to skip it.
- **The required name is unchanged**, so no PR needs a new ruleset.
- **Work in progress elsewhere.** `ci.yml`, `expand-cli.test.ts` and `.kit/parser-keywords.json` change often: rebase per PR and generate the last one again.

## Data changes (with grants)

n/a — no database.

## Open questions

- **OV-1** — Does `check-core` go too? With the old route gone it guards no app, and in the template it is always green. Recommendation: not in these PRs. It is a required check, so the owner must take it out of the live ruleset before the landing, and it touches the guards and the floor list. Make it a piece of its own after PR 5.
- **OV-2** — Two places outside this work name the old route. `test/hooks/rolhek-leerpunt.test.ts` imports `planAppInit`, so PR 5 turns it red until that test builds its configuration itself: `.claude/gates.json` without the key `onderhoud`. `rails/hooks/lib/` keeps words and comments about it that are no longer true after PR 3 to 5. Recommendation: PR 5 waits until the other thread has landed, and then changes that one test. The words and comments go in a later change of that thread; nothing depends on them.
