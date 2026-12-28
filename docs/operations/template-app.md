# An app made from the template (old route)

**Do not use this for a new app.** A new app starts from the starter: [START-NIEUWE-APP.md](../../START-NIEUWE-APP.md). This page keeps the steps for an app that
was made from the template itself with **Use this template**. No such app exists; the page goes when the scripts it describes go
([cleanup, stage G](../plans/backlog/framework-refactor.md)). The numbers 5.1, 5.2, 6.1 and 6.2 are those that the scripts name.

The machine, the login, the ports and the checks are the same as in the [setup playbook](../nieuwe-app.md). Commands run in the app folder, with
the copy of the scripts in the app: `~/.local/bin/mise exec node -- node scripts/kit/nieuwe-app.mjs <deelcommando>`.
A fork of the template changes `template.repository` in `.claude/gates.json`; `pnpm issue:leerpunt` and the lesson reads of the card follow it.
No allow rule names a repository (ADR 0101, 0120).
After `scripts/bootstrap.sh` the owner also runs `scripts/doctor.sh`; daily work is in [app-naslag.md](../app-naslag.md).

**No squash for the template connection.** The `-s ours` merge and every later template update must land on `main` as a real merge commit.
Squash throws away the second parent; the next merge of a `template-v` tag then conflicts on every file.

## Connecting and renaming

### 5.1 Connecting

"Use this template" creates a new history without a link to the template. Make that link once, with the script
(*The setup script*): first `--dry-run`, then for real.

```bash
~/.local/bin/mise trust
~/.local/bin/mise exec node -- node scripts/kit/nieuwe-app.mjs koppel --dry-run
~/.local/bin/mise exec node -- node scripts/kit/nieuwe-app.mjs koppel
```

`koppel` refuses with a dirty worktree, with more than one own commit and with a remote `template` with a URL other than
`template.repository` from `.claude/gates.json`. It sets the remote `template` with push URL `DISABLED` (never push to the template
by accident), fetches `template/main` and demands that the tree of `HEAD` is exactly that of `template/main`: if the
template changed since "Use this template", `-s ours` would silently hide that difference. Only then does it create the
merge commit `chore: link to template (<korte sha>)`. A second run reports `· already linked to template/main (skipped)`.

`-s ours` keeps the content of the app and registers the template as an ancestor. After that the merge of a `template-v<x.y.z>` tag brings in only new template commits (see "Een template-update binnenhalen").
Check: read `.template/nieuwe-app-koppel.json`: `uitslag` is `ok` and `head` is the new merge commit. Note
`gegevens.templateSha` (the full `template/main` SHA) and both tree IDs in the progress file.
`git log --oneline --graph -5` shows a merge with two parents; `git diff HEAD~1 --stat` is empty. **On
`✗ tree of HEAD differs from template/main; not linked`:** do not merge, do not throw away the content and do not secretly mark the template version as processed. Record the mismatch and ask for a targeted repair decision (for example a checked regeneration if the new repo holds no own work yet).

### 5.2 Renaming

pnpm does not exist here yet (phase 7); the script uses only Node, which mise installs on request:

```bash
~/.local/bin/mise trust
~/.local/bin/mise exec node -- node scripts/kit/app-init.mjs <slug> "<App-naam>" --dry-run   # toont welke bestanden het raakt
~/.local/bin/mise exec node -- node scripts/kit/app-init.mjs <slug> "<App-naam>"             # --owner <login> als de owner niet bramlambertjansen is
```

Later in the app the same thing is called `pnpm app:init`. The script (`scripts/kit/app-init.mjs`) does exactly the table below, plus the app name in `src/shared/app.ts` (mails) and
`<title>` in `src/web/index.html` (page title). It runs once: an app that is already renamed refuses it. What it does:

| File | Change |
|---|---|
| `package.json` | `"name": "app-template"` → `"name": "<slug>"` (the rest untouched) |
| `README.md` | Heading `# App-template` → `# <App-naam>`; first paragraph → origin sentence `Built on [<repo>](https://github.com/<repo>).`, with `<repo>` = `template.repository` from `.claude/gates.json`; remove the section **Starting a new app** (applies only to the template); the rest stays |
| `docs/nieuwe-app.md` | Nothing — leave it in place. Removing it gives a conflict on every template update |
| `CHANGELOG.md` | Rewritten: the file belongs to the app. Heading, `## [Unreleased]` and one line: `- Started from template v<versie> (<sha>).` The version comes from `src/core/shared/template-version.ts`; if that file is missing, the script stops |
| `LICENSE` | Removed: the MIT licence covers the template. The owner of the app chooses a licence for the app, or none. A `LICENSE` with another text stays. Someone other than the copyright holder of the template keeps the MIT notice for the template part, as the licence asks |
| `docs/template-changelog.md` | Nothing — leave it in place. It holds the changes of the template; a template update keeps it up to date |
| `docs/app.md` | Rewritten: the file belongs to the app. The stub of the template becomes the skeleton with the heading `# <App-naam>` and the headings "What the app is", "Provider and host", "Roles", "Terms" and "Own commands and pitfalls" (`scripts/kit/app-init.mjs`, `appAgentregels()`); see "The app's own agent instructions" under the reference |
| `.claude/gates.json` | Remove the line `"onderhoud": { "repository": "<template.repository>" },`: maintenance mode (ADR 0045) belongs to the template repo; the script refuses if that line can no longer be found. The line `"template": { "repository": … }` stays: from it the role gate (lesson target), `check-core` and `check:migrations` read which repo the template is (spec template-repo); without that key the script stops. Only if the owner is not `bramlambertjansen` (`--owner`): `goedkeurders` becomes `["<login>"]` or `["<org>/<team>"]` |
| `.github/CODEOWNERS` | Only with `--owner`: regenerated from the path table for the handle from `goedkeurders` (`scripts/kit/codeowners.mjs`); the script refuses without a path table or `goedkeurders`. `check-docs` demands that the file and its derivation stay equal |

`app:init` does not handle a description. Then add the given short description as its own paragraph under the app name in
`README.md`, keeping the origin sentence. During Phase 6.2 put the same description on the GitHub repo. Treat input
as text, not as shell code. Do not add an example app, app seeds or app data to the template; they belong only in the app repo.

Then in `docs/app.md`, under "What the app is", replace the line "To fill in after the intake" with the purpose and the users from
the intake, in one paragraph. "Provider and host" stays "No app ADR yet." until that ADR exists; the main session fills it in the PR
of that ADR. Nothing more belongs in it now; see "The app's own agent instructions" under the reference.

Do not touch `docs/`, `AGENTS.md`, `CLAUDE.md`, `.claude/`, `db/`, `compose.yaml`. They come from the template and are kept up to date through template updates.
There are two exceptions. `docs/app.md` belongs to the app: `CLAUDE.md` imports it and `app:init` rewrote it.
`.claude/gates.app.json` is the file of the app for its own protected paths; you create it only later, see "Een eigen
beschermd pad" under the reference.

```bash
git add -A
git commit -m "chore: rename to <slug>"
```

Check: `git status` clean; `git log --oneline -3` shows: rename, connect (merge), initial commit.

## Push and protection

### 6.1 Push (owner step)

**First check CI availability.** Both CodeQL checks are required in `.claude/decisions.json` and the CI workflow
`.github/workflows/codeql.yml` also runs for private apps. On a public repo CodeQL is available. If the owner chose
private, let them confirm that CodeQL is available for this repo. With unknown or missing availability: stop before the first push and ask for verification or an
explicit choice. Never change the chosen visibility yourself and do not treat missing checks as passed.

`--zonder-codeql` changes only the ruleset, not the CI workflow or the required checks of `pnpm pr:verify`. So it is
no working route to finish this setup. If the owner wants a profile without CodeQL, that first needs an
app-specific ADR and a coherent change of CI workflow, ruleset and verification registry. Until that route is built
and checked, the setup stays open here; a note in the final report alone does not solve this.

Before the owner step, check yourself, read-only: `git -C ~/code/<slug> log --oneline --graph -4` shows the rename commit
above a merge commit with two parents. If that is not right, stop and report it; the owner does not have to judge the git history.

> Ik heb twee wijzigingen lokaal klaargezet en gecontroleerd: de koppeling met de template (merge-commit) en de hernoeming.
> Agents pushen nooit naar `main`, dus dit doe jij, één keer:
>
> 1. Voer in je Ubuntu-terminal dit blok uit. Verwacht: een paar regels die eindigen op `main -> main`, zonder foutmelding.
>
>    ```bash
>    cd ~/code/<slug> && git push origin main
>    ```
>
> 2. Typ *klaar*, of plak de melding als er een fout staat.

Check: `git status -sb` shows no `ahead`; `gh api repos/<owner>/<slug>/commits/main --jq '.parents | length'` is `1` (rename commit) and
`gh api repos/<owner>/<slug>/commits/main~1 --jq '.parents | length'` is `2`.

### 6.2 Repo settings

"Use this template" copies no settings or rulesets. Set the basics now, before a PR exists, with the script
(*The setup script*): first `--dry-run`, then for real.

<!-- terminal: eigenaar -->

```bash
~/.local/bin/mise exec node -- node scripts/kit/nieuwe-app.mjs repo-instellingen --repo <owner>/<slug> --beschrijving "<korte beschrijving>" --dry-run
~/.local/bin/mise exec node -- node scripts/kit/nieuwe-app.mjs repo-instellingen --repo <owner>/<slug> --beschrijving "<korte beschrijving>"
```

`repo-instellingen` refuses if `--repo` is not the `origin` of the worktree, and if `main` on GitHub does not yet have the shape of 6.1
(rename commit above the connect merge). It turns merge commit and squash on (a merge commit is needed for template updates),
rebase and auto-merge off, branch deleted after the merge, workflows read-only and without PR approval, and Actions on with all
actions on a full SHA (`scripts/kit/nieuwe-app.mjs`, `schrijfInstellingen`); with `--beschrijving` also the short
description from the intake (at most 350 characters). The description goes along as an argument, not through a shell. If a
step fails, the script stops with `✗ … not set: <gh-melding>` and writes nothing more. Check: read
`.template/nieuwe-app-repo-instellingen.json`: `uitslag` is `ok`.

**Ruleset on `main` (owner step).** `scripts/github-ruleset.sh` sets the ruleset `main` following framework §10: no delete or force push,
a mandatory PR without review by a code owner and with 0 required approvals, no bypass, merge and squash,
and as required checks exactly `requiredChecks` from `.claude/decisions.json` (`gate:fast`, `gate:slow`,
`secrets`, `image`, `check:new-resource`, `check-core`, `codeql (actions)`, `codeql (javascript-typescript)`, `osv-scanner`, all from GitHub Actions). That is `main-dicht` of the template plus `codeql (javascript-typescript)`. Resolved review conversations are not required: `pnpm pr:merge` checks the review threads (ADR 0120).
`check-core` guards in an app the boundary around `src/core` and `docs/template` (ADR 0040, ADR 0089); in the template that check is always green.
`test/scripts/github-ruleset.test.ts` keeps the ruleset equal to the CI workflows; the list it compares with the ruleset payload is in [app-naslag.md](../app-naslag.md#ruleset-and-repo-settings).
Running it again updates the existing ruleset.
The script writes to GitHub with the login of the owner; you do not run it.

> 1. Voer in je Ubuntu-terminal dit hele blok uit. Verwacht: de ruleset wordt zonder fouten ingesteld.
>
>    ```bash
>    cd ~/code/<slug> && scripts/github-ruleset.sh <owner>/<slug>
>    ```
>
> 2. Typ *klaar*, of plak de uitvoer als er een ✗ staat.

Check the actual ruleset and the check names. The CI availability check from 6.1 stays in force; never leave out
required checks to get this step green.

Who merges (ADR 0093 points 2 to 5): the agent works under the account of the owner; there is no GitHub App, no
token and no bypass, not even for the owner. GitHub makes no distinction between a free and a protected path; that is done by
`pnpm pr:merge` on the path table on `main`. The main session merges a PR without a protected path as soon as the required checks are
green; if the PR touches a protected path (see "A protected path of your own"), the script refuses and the owner merges with the
button on GitHub. The main session answers a bot's review thread with `pnpm pr:reply <nr> <id> <body-file>`; `pnpm pr:merge`
refuses while a thread was not opened by a bot or is neither answered nor outdated, and then the owner merges (ADR 0120). An answer counts only from an account in
`leerpunt.accounts` of `.claude/gates.json` on `main`: set the GitHub ids of the owner of this app there. Only these accounts can ask an agent for something in an issue, PR
or comment; set both the id and the login, because the scripts read the id and the agent the login. That is a
safety net, not a boundary; the ruleset is a boundary against a mistake, not against circumvention.
Without a ruleset (a private repo without a paid plan) `pnpm pr:merge` works the same: it checks itself whether the required
checks are green. That too is a safety net, not a boundary; say that in the final report of Phase 10.
`guard.yml` only has the job `check-core`; the diff guard no longer exists (ADR 0089 point 5).

If the API refuses something:
- ruleset on a private repo without Pro/Team → the script reports it and stops; report the choice to the owner (Pro, organization with Team, or public). Do not change the visibility yourself.
- `sha_pinning_required` unknown → report: Settings → Actions → General → **Require actions to be pinned to a full-length commit SHA**.

Check after the ruleset owner step, read-only:

```bash
~/.local/bin/mise exec node -- node scripts/kit/nieuwe-app.mjs repo-instellingen --repo <owner>/<slug> --controleer
```

`--controleer` writes nothing and tests the ruleset `main` of the repo against the payload of `scripts/github-ruleset.sh` and the
settings above (`scripts/kit/ruleset-controle.mjs`). Read `.template/nieuwe-app-repo-instellingen.json`: `uitslag`
`ok` with the steps `ruleset` and `instellingen`. Every deviation is a step `fout` with the code as `id` and a repair line;
for the ruleset the owner runs `scripts/github-ruleset.sh <owner>/<slug>` again, for the settings you run
`repo-instellingen` again. No ruleset `main` (also for a private repo without Pro/Team) is an error: the owner chooses
Pro, an organization with Team, or public. `pnpm pr:merge` does not read the ruleset (ADR 0093 point 5); run `--controleer`
again if you doubt whether it is still in place.

## Een template-update binnenhalen

By the owner, or by the agent up to and including the PR. This is the only procedure for a template update; carry out the steps in
order in an Ubuntu terminal, with a clean worktree (`git status --short` is empty).

An update is the merge of a release of the template: a tag `template-v<x.y.z>` (ADR 0094, spec `template-release`).
In the steps, fill in the newest release for `<x.y.z>`; you skip releases in between in the merge, not in the notes.

1. Fetch the template and its release tags. Expected: both commands end without an error. `--no-tags` with the refspec fetches
   only `template-v*`, no `v*` tags of the template that can clash with tags of the app. If the second fetch refuses a
   tag ("would clobber existing tag"), a release tag was moved in the template: merge nothing and report it to the owner.

   ```bash
   cd ~/code/<slug>
   git fetch --no-tags template main
   git fetch --no-tags template 'refs/tags/template-v*:refs/tags/template-v*'
   ```

   If the app fetched earlier without `--no-tags`, a `v*` tag of the template may be present locally: a local `v*` tag that
   is not in `git ls-remote --tags origin` comes from the template. Delete it locally with `git tag -d <tag>` before the
   app tags itself or uses `git push --tags`.

2. Read which releases are open and what their notes "Bij een update" are. Expected: per release you know what you must do before and what
   after the merge. A note with "eerst in een eigen PR" (the marker from
   `docs/template-changelog.d/README.md`) you carry out before step 3: as a separate PR on `main` of the app, merged; only then
   do you start step 3. Example: an app from before `0.2.0` without the key `template` first adds
   `template.repository` to `.claude/gates.json` this way. All other notes follow in step 5. If the app is on `0.2.0` or
   higher (`TEMPLATE_VERSION` in `src/core/shared/template-version.ts`), do it with `pnpm template:status` (reads only local
   refs, fetches nothing); it puts the marked notes at the top under "Before the merge (own PR):" and the rest under "After
   the merge:" (`scripts/kit/template-status.mjs`, `openstaand`):

   ```bash
   cd ~/code/<slug> && pnpm template:status
   ```

   If the app is below `0.2.0`, it does not have that command yet (it comes in with the merge of `template-v0.2.0` or
   later). Then read in the change list of the newest tag every release above the version of the app; an app on `0.1.0`
   that already merged `template/main` earlier skips a note that it already carried out then. Search yourself for the
   marker "eerst in een eigen PR": the same order applies, also for an instruction under `## [Unreleased]` of an
   earlier merge of `template/main` that has not been carried out yet.

   ```bash
   cd ~/code/<slug>
   git show template-v<x.y.z>:docs/template-changelog.md | less
   ```

3. Create a branch from `origin/main` and merge the tag as a real merge commit (no squash, no rebase). Expected: a
   merge commit with two parents, or a list of conflicts.

   ```bash
   cd ~/code/<slug>
   git fetch origin main && git switch --no-track -c chore/template-v<x.y.z> origin/main
   git merge --no-edit template-v<x.y.z>
   ```

4. Resolve conflicts and finish the merge with `git commit`. App-specific things stay, you take over rules from the template;
   `CHANGELOG.md` and `docs/app.md` belong to the app (keep the version of the app); you take `src/core/` and `docs/template/`
   unchanged from the tag, before `git commit` (`git checkout --no-overlay template-v<x.y.z> -- src/core docs/template`;
   `--no-overlay` also removes files that only the app had there), not from `template/main`: if there are already commits after the
   tag, core is not equal to the merged commit and `check-core` turns red. Never put them back in a separate commit after
   the merge: `check-core` refuses every commit with one parent that changes either zone
   (`scripts/kit/check-core.mjs:128`). Expected: `git status`
   reports no more conflicts and `git log --oneline --graph -3` shows the merge with two parents.
5. Carry out the other notes "Bij een update" from step 2 (not the ones with "eerst in een eigen PR"; those are already on `main`),
   of every open release and in ascending version, in their own commits on this branch. Expected: every note is carried out
   or demonstrably not applicable.
6. Install the dependencies, apply the migrations to the local database (not production), regenerate the schema and
   commit it. Expected: `pnpm install` ends without an error, `pnpm db:migrate` applies the new migrations, and after
   `pnpm db:generate` `git status --short` shows at most `db/schema.snapshot.sql` and `src/api/db/schema.ts`.
   If it also shows `src/core/api/db/schema.ts`, stop and commit nothing: the app changed a table of the kit. That is a lesson for the template.

   <!-- terminal: eigenaar -->

   ```bash
   cd ~/code/<slug>
   pnpm install
   pnpm db:migrate
   pnpm db:generate
   git add db/schema.snapshot.sql src/api/db/schema.ts
   git diff --cached --quiet || git commit -m "chore: regenerate schema after template update"
   ```

7. Run the fast gates. Expected: every gate ✓. Red: see the table below.

   ```bash
   cd ~/code/<slug> && pnpm gate:fast
   ```

8. Push and open the PR. The agent also pushes a change in `.github/workflows/`: it works under your `gh` login with scope
   `workflow` (ADR 0093). `.github/**` is a protected path, so you (the owner) merge such a PR.
   The update changes checked files, so `pnpm pr:create` does not run on this branch: the owner opens the PR.
   Expected: a PR whose CI turns green (`gate:fast`, `gate:slow`, `check-core` and the other required checks).

   ```bash
   cd ~/code/<slug>
   git push origin HEAD
   ```

   The owner opens the PR on GitHub with **Compare & pull request**, with the title `chore: template-update template-v<x.y.z>`.

9. First check step 10: a removed required check needs the ruleset before this merge. The owner merges with
   **Create a merge commit**, never squash. Expected: the CI on `main` is green.
10. If the update changes `requiredChecks` in `.claude/decisions.json`, the owner runs
   `scripts/github-ruleset.sh <owner>/<slug>` again: after the merge for an added check, but before the merge, from a
   checkout of the update branch, for a check that goes together with its job (that job never reports on the update PR,
   so the PR would wait forever; all other required checks are green first). Expected: the ruleset follows the new list
   (ADR 0073).

A red check during a template update:

| Check and message | Cause | Do |
|---|---|---|
| `check:migrations`: "not later than the newest existing version" on a migration of the app | An own migration, not merged yet, is older than a migration that is already on `main` | Give the own migration a new timestamp (rename the file), `pnpm db:generate`, commit |
| `check:migrations`: the same message on a migration of the template | Your local `template/main` is behind and does not know the file yet, or the file was changed or renamed in the merge; only an older migration with the same name and content as in the template is exempt | First `git fetch --no-tags template main` and again; if it stays red: `git checkout template/main -- db/migrations/<bestand>`; never change a template migration |
| `check:migrations`: "`refs/remotes/template/main` cannot be read" | The template has not been fetched locally, or cannot be reached in CI | `git fetch --no-tags template main` and again; in CI the check fetches the template itself and the template repo must be readable without login |
| `check:migrations`: "…, or a reason directly above the statement: -- unsafe-ok(…)" (or "this unsafe-ok covers nothing") on a migration of the app | An own migration, not merged yet, would lock or lose data in a filled database (spec migration-safety) | Write the safe form that the message names, or give a reason directly above the statement: `-- unsafe-ok(<rule>): <reason>`; then `pnpm db:generate`, commit |
| `check:migrations`: the same message on a migration of the template | Your local `template/main` is behind and does not know the file yet, or the file was changed or renamed in the merge; a migration with the same name and content as in the template is exempt | First `git fetch --no-tags template main` and again; if it stays red: `git checkout template/main -- db/migrations/<bestand>`; never change a template migration |
| `check:migrations`: "changed" or "deleted" | A committed migration was changed while resolving conflicts | Put it back as on `origin/main`; a change is a new migration |
| `check:migrations`: "kept for the kit" or "is a name of the kit" | A migration of the app takes a name (`kit_` or one of `scripts/kit/kit-names.json`) or a version (60 to 99) of the kit; on a migration of the template your local `template/main` is behind, or the file was changed or renamed in the merge (spec kit-names) | On a migration of the app: give it another name or a new timestamp. On one of the template: first `git fetch --no-tags template main` and again; if it stays red: `git checkout template/main -- db/migrations/<file>`; never change a template migration |
| `check:migrations` on `main` after the merge: "fix it with a new migration" | A migration arrived on `main` after a newer one (a PR that was green against an older `main`) | Do not rename; write a new migration that records the intended end result |
| `check:snapshot` (in `gate:slow`) | The generated schema is behind the migrations | Step 6 again and commit; never edit by hand |
| `check:snapshot`: "the build in version order fails" | A migration fails on a fresh database, for example one of the app that is already on `main`, because an older template migration now runs before it; or the runner itself failed, for example on an image | Take the first error in the runner output as the starting point. If the failing migration is your own and not on `main` yet, repair it. If a template migration is the cause, leave the PR unmerged until a template release fixes it, and report it as a lesson to the template |
| `check:snapshot`: "in order of arrival … the schema differs" | An added migration (usually a template migration) is older than a migration of the app and both touch the same object: production, where the older one runs after the newer one, gets a different schema than a fresh database | Do not rename or change the named migration; write a new migration that records the intended end result, then step 6 again. If the template migration is the cause: report it as a lesson to the template |
| `check:snapshot`: "the build in order of arrival fails" | As above, but the older migration fails after the newer one: dbmate stops there, also in production, and reaches no later migration | A new migration at the end does not help here. Take the first error in the runner output as the starting point. If the failing migration is your own and not on `main` yet, give it a newer timestamp. If it comes from a template release, leave the PR unmerged until a template release fixes it, and report it as a lesson to the template (leerpunt #810) |
| `check-core` | `src/core/` or `docs/template/` differs from the template, or the update is no real merge of a `template-v` tag (squash, rebase, cherry-pick) | Repair in the merge commit itself, not in a separate commit after it (that one is red too): if the merge is not committed yet, `git checkout --no-overlay template-v<x.y.z> -- src/core docs/template` and `git commit`; if the merge is the last commit and the branch is not pushed yet, the same followed by `git commit --amend --no-edit`; if the branch is already pushed (`check-core` runs in CI, so usually that is when you see it) or there are already commits after the merge, start again from step 3 on a branch with another name (for example with `-2` after it), open a new PR and close the old one (an amend after the push needs a force push, and no agent does that) |
| Conflict in `.github/CODEOWNERS`, or `check-docs`: `docs:spiegel:codeowners` | The file is generated from the path table of the template plus `.claude/gates.app.json` of the app, and both sides changed | Take either version, regenerate with `node scripts/kit/codeowners.mjs --schrijf` and commit; never merge by hand |
| Conflict on `docs/app.md` | The template changed the stub and the app rewrote the file | Keep the version of the app (`git checkout --ours docs/app.md`, `git add docs/app.md`); the file belongs to the app |
| `check-docs`: `docs:app-md:<…>`: "is missing; CLAUDE.md imports it" | The update brought the import into `CLAUDE.md`, but `docs/app.md` was removed in the app or never committed | Write the skeleton from `appAgentregels()` (`scripts/kit/app-init.mjs`), fill it and commit; see "The app's own agent instructions" |
| `check-docs`: `docs:gates-app:<glob>`: "is already in .claude/gates.json" | The template now protects a glob itself that is also in `.claude/gates.app.json`; when reading, the strictest applies per column | Remove the row from `.claude/gates.app.json` or make the glob more specific, regenerate CODEOWNERS and commit |

A template migration that is older than a migration the app has already applied runs in production after that newer one and on
a fresh database before it. `check:migrations` lets it through if it comes unchanged from the template
(`scripts/kit/check-migrations.mjs`), and `check:snapshot` then proves that the order makes no difference for the schema: it
also builds the schema in order of arrival and compares the two dumps (`scripts/check-snapshot.sh`). Rows that a
migration inserts or updates fall outside that comparison; check such a migration for that yourself.

App-specific ADRs are in `docs/adr/` and app specs in `docs/specs/`, with their own numbering; `node scripts/kit/feiten.mjs adr` names the next free number, also taking into account open branches on `origin` and the other worktrees; first run `git fetch --prune origin`, because it does not see an unpushed session on another machine. The documents of the template are in `docs/template/` and an app does not change them (ADR 0089 points 1 and 6).

## Fout → oorzaak

| You see | Cause | Do |
|---|---|---|
| `Use this template` is missing / `is not a template repository` | Checkbox Template repository off | Phase 4.2 |
| `refusing to merge unrelated histories` | `--allow-unrelated-histories` forgotten | Use the command from 5.1 exactly |
| Template update conflicts on everything | Connection or an earlier update was squashed | Connect again with `-s ours` on a branch, merge as a merge commit |
| dbmate `permission denied for database app` | Run as the wrong role | Only through `pnpm db:migrate` / `scripts/db-migrate.sh` (uses `MIGRATOR_DATABASE_URL`) |
| `doctor.sh`: ✗ git hooks are missing | `scripts/bootstrap.sh` not run (completely) | The owner runs `scripts/bootstrap.sh` again (Phase 7.2) |
