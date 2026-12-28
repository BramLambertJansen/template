---
status: approved # architect; de merge door de eigenaar is het besluit (ADR 0046); OV-1 t/m OV-7 besloten 2026-11-18, OV-8 en OV-9 2026-11-26
namespace: nieuwe-app-script
---

# New app: deterministic setup steps as a script

> Since plan D46 a new app starts from the starter. `docs/nieuwe-app.md` uses `preflight`, `poorten` and `db-bewijs`, always from the copy in
> `~/setup`. ADR 0133 removed `koppel` and `repo-instellingen` with the page of the old route: what this spec says about them and that page (How it works, items 5, 7 and 10, their texts, and
> "playbook 5.1, 5.2, 6.1 and 6.2") is history. The check of the ruleset is `scripts/kit/ruleset-controle.mjs` (spec `old-app-route-removed`).

## Goal

`scripts/kit/nieuwe-app.mjs` carries out the deterministic steps of `docs/nieuwe-app.md` (preflight, connection to the
template, ports and `.env.local`, database proof; in build step 2 the repo settings), reports per step ok or an error with
a fix, and writes a result file that the agent reads; the playbook keeps the guidance, the hand-offs and the error table.

**Background.** Review finding F6: the playbook is 1133 lines (78 KB, ~33k tokens) with about ten owner tasks and a lot of
executable prose. Lesson #571: ports and `.env.local` are done by hand, `API_PORT`/`WEB_PORT` are missing from
`.env.example`. Lesson #561: of bootstrap and doctor the agent only sees "done", not the outcome.

**Route and decision.** Full and risk work (R-WORK-04): the `-s ours` connection is hard to repair after the push, and
build step 2 writes security settings with the owner's `gh` login (a boundary of trust). A separate tester before the
developer. Two build steps (OV-1):

- **Build step 1** — not critical work: no path in "Also affects, build step 1" has `besluit-pr` or `altijdVragen`
  (`scripts/**` and `.env.example` `voorReview`, `docs/nieuwe-app.md` `gate`, `test/**` `gate`; `feiten.mjs pad`).
  `scripts/kit/pr-merge.mjs` (`besluit-pr`, `.claude/gates.json`) is not touched by build step 1.
- **Build step 2** (`repo-instellingen`) — critical work (R-WORK-05, critical when in doubt: security settings of the
  repo). Its own PR after build step 1, with a spec review of the changes in this spec, a separate tester, and the owner's
  approval on the PR as the decision (R-REPO-02); in the template no decision PR (R-WORK-05). `--controleer` tests the shape
  of ADR 0093 point 2 with its own read-only module (OV-8); `scripts/kit/pr-merge.mjs` no longer supplies anything (since
  ADR 0093 no `grensRedenen` or `REDEN_` constants).

No ADR: no dependency (only `node:` modules), no contract between zones, and the agent gets no right it does not have
now (OV-2); `--controleer` only reads. `#561` stays open after the build: point 3 (test session) and the leftovers are out of scope of this spec; the PR of
build step 1 reports on the issue which points are done.

## Roles and who sees what

| Who | Does | Does not |
|---|---|---|
| Setup agent | runs `preflight`, `koppel`, `poorten`, `db-bewijs`, after build step 2 also `repo-instellingen`; reads the result files | docker through the script (the read commands for leftovers stay in the playbook), installing the toolchain, bootstrap, pushing to `main`, setting the ruleset, overwriting `.env.local` |
| Owner | root setup, `scripts/bootstrap.sh`, `pnpm dev`, first push, `scripts/github-ruleset.sh`, cleaning up leftovers | — |
| Doctor and bootstrap | write their outcome to a result file (#561) | repair anything |

The result file is evidence of what the script saw, not a boundary: the agent can overwrite it. It counts alongside the
agent's own check from the playbook, not instead of it.

## How it works (binding)

1. **Invocation.** `node scripts/kit/nieuwe-app.mjs <deelcommando> [opties] [--dry-run]`. Static imports only `node:`,
   so that the file also works on its own (OV-3); only `repo-instellingen --controleer` loads a repo module (How it works
   item 7, build step 2).
   Node version (R-WORK-25, OV-3): before the clone the agent runs the script only with the pinned version from `mise.toml`
   of the starter: `~/.local/bin/mise exec node@<versie uit mise.toml> -- node ~/setup/nieuwe-app.mjs …`,
   never `mise exec node --` without a version. In an app from the starter, which does not hold the script, the copy in `~/setup` stays in use, from
   the app folder: `~/.local/bin/mise exec node -- node ~/setup/nieuwe-app.mjs …`. In an app made
   from the template (old route) only the copy in the repo is used after the clone. The exception in the hard rule "You install no
   toolchain" of `docs/nieuwe-app.md` names `~/setup/nieuwe-app.mjs`: only Node, only the pinned version.
   **Windows mode** (playbook "Recognizing the environment"): the agent invokes the same line through
   `wsl.exe -d <distro> -- bash -lc "cd ~/setup && <regel>"` (after the clone `cd ~/code/<slug>`), never from the
   Windows worktree (then the worktree is `/mnt/c/…` and `pad` fails), and reads a result file with
   `wsl.exe -d <distro> -- bash -lc "cat <pad>"`, not through `\\wsl$`.
   Exit code 0 if every step is ok or skipped, 1 on an error, 2 on wrong usage. Never `docker`, `pnpm`, `npm`,
   `sudo`, `git push` or a shell with input in it (`execFileSync` with an argument list).
2. **Output per step**, like `scripts/doctor.sh`: `✓ <melding>`, `· <melding> (skipped)` or
   `✗ <melding>` with on the next line `  → <herstel>`. With `--dry-run`: `(dry-run) ` before every line of a writing
   step; nothing is written except the result file (with `"dryRun": true`).
3. **Result file** (OV-4): `.template/nieuwe-app-<deelcommando>.json`, relative to the git root of the worktree
   (`git rev-parse --show-toplevel`), `.template/` in `.gitignore`. Outside a git repo (preflight in `~/setup`) the script
   writes to `~/setup/.template/nieuwe-app-<deelcommando>.json` and `head` is null. At the start the script deletes its
   own result file, so that an aborted run leaves no old file behind. On exit code 2 it writes no file: with a known
   subcommand its own file has then been deleted, with an unknown or missing subcommand it touches no file. Shape:
   `{ "schema": 1, "commando", "tijd" (ISO), "head" (sha of null), "dryRun", "uitslag": "ok"|"fout", "stappen": [{ "id",
   "status": "ok"|"fout"|"overgeslagen", "melding", "herstel" (string of null) }], "gegevens": {…} }`. `head` is
   `git rev-parse HEAD` at the moment of writing, so after the step (for `koppel` the new merge commit). No secrets, no
   content of `.env.local`. Doctor and bootstrap write in the same shape (How it works item 9). **Freshness:** the agent counts a
   result file only if `head` equals its own `git rev-parse HEAD` directly after the step (or null outside a
   repo) and `tijd` lies after the moment at which it gave the step or hand-off (noted in `SETUP-PROGRESS.md`); otherwise it
   counts as missing.
4. **`preflight [--slug <slug>] [--zichtbaarheid public|private]`**, read-only. Steps: `os` (Ubuntu 24.04 or 26.04
   from `/etc/os-release`; macOS or another version is an error, OV-7), `pad` (worktree not under `/mnt/<letter>`), `systemd`
   (WSL only: PID 1 is `systemd`), `tools` (`git gh jq bwrap socat psql` and `~/.local/bin/mise`), `inotify` (≥ 524288),
   `gh-login` (logged in with scope `workflow`), `template` (`is_template` true for `template.repository`; without `.claude/gates.json` the starter from
   "You start a new application from [<owner>/<repo>]" in `START-NIEUWE-APP.md` next to the script or in `~/setup`, not the repo of its download links,
   without a literal repo in the script; unknown is an error), `plan` (only with `private`: `gh api user --jq .plan.name`; `null` is
   the error "unknown"), `slug` (valid: lower-case letters, digits and single hyphens between them, starts with a letter, at most 50 characters; `~/code/<slug>` and `<login>/<slug>` do not exist; if they exist and
   the `origin` of `~/code/<slug>` equals `<login>/<slug>`, then skipped with `resuming: check
   SETUP-PROGRESS.md`), `poorten` (the five default ports free according to the free rule of How it works item 6; taken is skipped
   with the message that `poorten` shifts).
5. **`koppel`** (playbook 5.1). Template URL: `https://github.com/<template.repository>.git` from `.claude/gates.json`
   (a fork adjusts it). Refuses on a dirty worktree. `overgeslagen` if `HEAD` or `HEAD~1` (after the rename commit of
   5.2) is a merge whose second parent is in `template/main` (`git merge-base --is-ancestor`). Otherwise it refuses
   if `HEAD` is not the only, parentless commit. An existing remote `template` with the right URL and push URL `DISABLED`
   is ok (resumption); another URL is an error. Then: remote `template` with push URL `DISABLED`, `git fetch template`, tree of
   `HEAD` equal to that of `template/main` (otherwise an error, no merge). With `--dry-run` it creates no remote and fetches
   with `git fetch <url> main` (only `FETCH_HEAD` and objects change) for the tree comparison. Then
   `git merge --allow-unrelated-histories -s ours template/main -m "chore: link to template (<korte sha>)"` and a check: two
   parents, `git diff HEAD~1 --stat` empty. `gegevens`: the full template sha and both tree IDs.
6. **`poorten [--env]`** (playbook 7.1). If `.env.local` exists, `poorten` chooses nothing (with and without `--env`) and writes
   nothing: it only reads the port keys (like `port()` in `scripts/doctor.sh`) and takes over the five ports in
   `gegevens`. Only a missing `API_PORT` or `WEB_PORT` gets the default value. If the file is not readable,
   empty, or `PG_PORT`, `MAIL_UI_PORT` or `SMTP_PORT` is missing, the step `env-bestaand` is an error, without falling back to the
   default ports and without `gegevens` (the sandbox of Claude Code masks `.env.*`; a masked file can come back
   empty). Otherwise `env-bestaand` is ok if the port keys and the URL ports (the keys below) agree with each other,
   and an error with only the key names if they do not. Without `.env.local` it chooses the first `k` in 0..9 for which all
   five ports `basis + 10·k` are free (base 54322, 54324, 54325, 8787, 5173); free means: `listen` succeeds on `127.0.0.1` and
   `0.0.0.0`, and if the machine has IPv6 also on `::1` and `::` (Vite binds to `localhost`, often `::1`). `gegevens`:
   `{ pg, mailUi, smtp, api, web, origin }`. With `--env` and without `.env.local`: a copy of `.env.example` in which only
   `PG_PORT`, `MAIL_UI_PORT`, `SMTP_PORT`, `API_PORT`, `WEB_PORT`, the port in `DATABASE_URL`, `AUTH_DATABASE_URL`,
   `MIGRATOR_DATABASE_URL`, `SMTP_URL` and the whole value of `APP_ORIGIN` and `AUTH_BASE_URL` (`http://localhost:<web>`)
   change.
7. **`repo-instellingen --repo <owner>/<slug> [--beschrijving <tekst>] [--controleer]`** (build step 2; playbook
   6.1 check and 6.2). Refuses if `--repo` is not the `origin` of the worktree. Only in the writing mode does it also
   refuse if `main` on GitHub does not yet have the shape rename commit (one parent) above connect merge (two parents);
   `--controleer` does not look at that shape. **Shape of `main`:** one call `gh api repos/<repo>/commits/main` (number of
   parents and the sha of the first parent), then `gh api repos/<repo>/commits/<sha van de eerste ouder>` (number of parents);
   correct is 1 and 2, no `main~1`. A 404 on `main` is the wrong shape (the push first); any other `gh` error on either
   of the two is "main op GitHub niet te lezen" (Reuse and UX), without a writing call.
   **`--beschrijving`** is at most 350 characters; longer is exit code 2 with the usage error from Reuse and UX. It is passed as
   one argument `--description=<tekst>`.
   **Writing:** three steps in this order, exactly what `MERGE_METHODEN`, `WORKFLOW_RECHTEN` and `ACTIONS` below
   test, as in playbook 6.2: `merge-instellingen` (`gh repo edit <repo> --enable-merge-commit --enable-squash-merge
   --enable-rebase-merge=false --delete-branch-on-merge --enable-auto-merge=false`, with `--description=<tekst>` if
   `--beschrijving` is given), `workflow-rechten` (`-X PUT repos/<repo>/actions/permissions/workflow` with
   `default_workflow_permissions` `read` and `can_approve_pull_request_reviews` false) and `actions` (`-X PUT
   repos/<repo>/actions/permissions` with `enabled` true, `allowed_actions` `all`, `sha_pinning_required` true). If a
   step fails, then the `✗`/`→` of that step from Reuse and UX, with in the message only the first line of the stderr of
   `gh`, exit code 1, and no further writing call; if `sha_pinning_required` is in the output of a failing step,
   then the text `✗ sha_pinning_required unknown`. The owner sets the ruleset itself.
   **`--controleer`** (OV-8, OV-9) writes nothing on GitHub and, with a dynamic `import()`, only in this path, loads
   `scripts/kit/ruleset-controle.mjs` (new). That module:
   - exports `controleerRuleset(gh, { repo, requiredChecks })` and `controleerInstellingen(gh, { repo })`; both return
     a list `{ code, details }` (empty = equal), with `code` from the fixed list below and `details` a list of
     names per code (below), never a value. They do not throw on a `gh` error. Small functions (R-CODE-02).
   - `gh` is injected with the shape of the existing `voer()` (`scripts/kit/nieuwe-app.mjs:91-99`):
     `(args) => { ok, stdout, stderr }`. The module calls it only with `api <endpoint>`, never with `-X`, `--method`,
     `--input`, `-f`, `-F` or `--field`. Static imports only `node:`; no texts of its own (`nieuwe-app.mjs` and later
     `check-github` make those).
   - Ruleset codes, against the payload of `scripts/github-ruleset.sh:67` (ADR 0093 point 2; the Pro message on line 97), from
     `repos/<repo>/rulesets` (only items with `source_type` `Repository`; org rulesets do not count here; an item without `source_type` gives `RULESET_ONLEESBAAR`) and
     `repos/<repo>/rulesets/<id>`:
     - `RULESETS_NIET_BESCHIKBAAR`: the list fails and "Upgrade to GitHub Pro" is in stdout or stderr. Details: empty.
     - `GEEN_RULESET`: no ruleset named `main`. Details: empty.
     - `RULESET_NIET_ACTIEF`: `enforcement` not `active`, `target` not `branch`, or `conditions.ref_name` not exactly
       include `~DEFAULT_BRANCH` and exclude empty. Details: the deviating field names.
     - `BYPASS`: `bypass_actors` not empty or `current_user_can_bypass` not `never`. Details: those field names.
     - `REGELS`: a rule `deletion`, `non_fast_forward` or `pull_request` is missing, a rule type beside the four, or in
       `pull_request` one deviates: `required_approving_review_count` 0, `dismiss_stale_reviews_on_push` true,
       `require_code_owner_review` and `require_last_push_approval` false, `required_review_thread_resolution` false
       (`pnpm pr:merge` checks the threads itself, ADR 0120),
       `allowed_merge_methods` exactly merge and squash. Details: rule type, or `pull_request.<parameter>`.
     - `CHECKS`: the rule `required_status_checks` is missing, the names as a set are not exactly `requiredChecks`,
       an `integration_id` is not 15368, or `strict_required_status_checks_policy` is true. Details: the missing and
       extra check names, the check name with a different `integration_id`, or `required_status_checks` /
       `strict_required_status_checks_policy`.
     - `RULESET_ONLEESBAAR`: another `gh` error, no JSON, or a missing field (precedence rule). Details: the
       endpoint (path) or the field name.
   - Settings codes, against what the writing mode above sets (playbook 6.2), from `repos/<repo>`,
     `repos/<repo>/actions/permissions/workflow` and `repos/<repo>/actions/permissions`; details are the deviating
     field names:
     - `MERGE_METHODEN`: `allow_merge_commit` and `allow_squash_merge` true, `allow_rebase_merge` and `allow_auto_merge`
       false, `delete_branch_on_merge` true.
     - `WORKFLOW_RECHTEN`: `default_workflow_permissions` `read`, `can_approve_pull_request_reviews` false.
     - `ACTIONS`: `enabled` true, `allowed_actions` `all`, `sha_pinning_required` true.
     - `SHA_PINNING_ONBEKEND`: `sha_pinning_required` is missing. Details: empty.
     - `INSTELLINGEN_ONLEESBAAR`: a `gh` error, no JSON, or a missing field (precedence rule). Details: the
       endpoint (path) or the field name.
   - **Precedence rule for missing fields:** if a whole rule (type) is missing, then `REGELS` or `CHECKS`; if a
     field within a present rule is missing, or a top-level field (also `bypass_actors`, `current_user_can_bypass`), then
     `RULESET_ONLEESBAAR` with the field name as `<regeltype>.<veld>` (a check without `integration_id`:
     `RULESET_ONLEESBAAR` with `required_status_checks.integration_id`, not `CHECKS`); if `sha_pinning_required` is missing, then only `SHA_PINNING_ONBEKEND`; if another
     settings field is missing, then `INSTELLINGEN_ONLEESBAAR`. An endpoint that fails or gives no JSON yields only its
     `…_ONLEESBAAR` (or `RULESETS_NIET_BESCHIKBAAR`, `GEEN_RULESET`) and no other code from that response. Fields from
     GitHub that are not named here (such as `required_reviewers`, `do_not_enforce_on_create`) are ignored by the module.
   `nieuwe-app.mjs` reads `requiredChecks` from `.claude/decisions.json` and gives the module, as `gh`, the existing `voer()`
   with `gh` as the command (one adapter). Both functions always run. Per finding a step `fout` with as `id` the code
   in lowercase with `-` for `_`, and the text from Reuse and UX with `<details>` comma-separated; a function
   without findings gives its own step ok (`ruleset` or `instellingen`). Exit code 0 only without findings;
   `--controleer` does not test the description or the shape of `main`.
8. **`db-bewijs [--pg <poort>]`** (playbook 8). PG port from `--pg`, otherwise from `.template/nieuwe-app-poorten.json`, otherwise
   an error; it never reads `.env.local`. Users and passwords from `MIGRATOR_DATABASE_URL` and `DATABASE_URL` of
   `.env.example` (local demo values). The six assertions from the table of playbook 8, each a step with `id`
   `migraties`, `schemas`, `geen-superuser`, `api-zonder-rol`, `rol-zonder-gebruiker`, `rolwissel-lokaal`.
9. **Doctor, bootstrap and dev (#561, #571).**
   - `scripts/doctor.sh` (full and `--machine`) also checks the consistency of the ports in `.env.local` (the same
     keys as step 6; only ports, never show values). At the start it deletes `.template/doctor-<full|machine>.json`
     and writes that file at the end, also on an early abort (trap on `EXIT`; `uitslag` `fout` on an exit code
     ≠ 0). `--quick` writes and deletes nothing.
   - `scripts/bootstrap.sh` deletes `.template/bootstrap.json` and `.template/doctor-machine.json` at the start, and
     writes `.template/bootstrap.json` with per step (`mise-trust`, `mise-install`, `pnpm-install`, `lefthook`,
     `doctor-machine`) the status, also on an error (trap on `EXIT`): the failing step `fout`, the steps after it
     `overgeslagen`. It writes with `printf` in shell, without Node or `jq` (with a failing `mise install` there is no Node).
   - `scripts/dev.mjs` checks before `docker compose` that `API_PORT` and `WEB_PORT` are free (free rule of How it works
     item 6, imported from `scripts/poorten.mjs`, which holds the same definition as `nieuwe-app.mjs`; a test keeps the two
     equal). It reads only those two keys from `.env.local` (if that file is missing: from
     `.env.example`), with 8787 and 5173 as the fallback. If `.env.local` is missing, it copies `.env.example` only if
     `PG_PORT`, `MAIL_UI_PORT` and `SMTP_PORT` from the default ports are free as well; otherwise exit 1 with a reference to
     `poorten --env`.
10. **Playbook** (OV-5). `docs/nieuwe-app.md` names in 7.1 and 8 the subcommand and the
    result file instead of the command blocks. The reference sections "Reference: daily work", "The app's own agent
    instructions" and "A protected path of your own" are in `docs/app-naslag.md`, to which the page of the old route
    points. "Een template-update binnenhalen" is on that page too; the playbook keeps the heading with a pointer, because
    `scripts/check-snapshot.sh` names it. `pnpm leespad` gets a kind `playbook` (path `docs/nieuwe-app.md`, bytes, target value 35 KB): a
    metric, never red (ADR 0065 point 2).

## Data changes (with grants)

n/a — no database, migration or grant; the result files are in "How it works (binding)".

## Routes and error codes

n/a — no API route, permission or error code; a CLI with subcommands (see "How it works (binding)").

## Integration

n/a — no external service of the app; `gh` in build step 2 is the owner's CLI (How it works item 7), not an integration from the registry (ADR 0077).

## Copy the shape of

No account management path from `docs/gouden-pad.md` fits (this is a setup script, not a feature). The shape comes from:

- `scripts/kit/app-init.mjs` (withdrawn) — `parseArgs`, its own error class, first plan then write, `--dry-run`, `import.meta.main`
- `scripts/doctor.sh` — `ok`/`fail` with a fix line and the count at the end
- `scripts/github-ruleset.sh` — reading `requiredChecks` from `.claude/decisions.json`, `gh api` with the payload through stdin
- `test/scripts/github-ruleset.test.ts` — `gh` as a stub on `PATH`
- `test/scripts/app-init.test.ts` (withdrawn) — fixture repo in `mkdtempSync`, cleanup in `afterEach`

## Reuse and UX

- Existing components: n/a — no UI. The slug rule stands in `scripts/kit/nieuwe-app.mjs`, with fixed
  valid and invalid slugs in its test. Reused: `requiredChecks` from `.claude/decisions.json`, and in build step 2
  the payload of `scripts/github-ruleset.sh` as the expected ruleset (through the test of AC-19, no second list in prose).
- All visible text verbatim (`<…>` filled in):
  - usage: `Usage: node scripts/kit/nieuwe-app.mjs <preflight|poorten|db-bewijs> [opties] [--dry-run]`
  - closing line: `nieuwe-app <deelcommando>: ok (<n> steps) → .template/nieuwe-app-<deelcommando>.json` or
    `✗ nieuwe-app <deelcommando>: <n> error(s) → .template/nieuwe-app-<deelcommando>.json`
  - `✗ operating system not supported: <naam versie>` / `→ this setup supports Ubuntu 24.04 and 26.04 (START-NIEUWE-APP.md)`
  - `✗ tree of HEAD differs from template/main; not linked` / `→ stop and put a recovery choice to the owner (docs/nieuwe-app.md, 5.1)`
  - `✗ working tree not clean` / `→ commit or restore first; koppel runs only on a fresh copy`
  - `· already linked to template/main (skipped)`
  - `✗ no free port set between +0 and +90` / `→ stop an old stack of this slug or ask the owner (docs/nieuwe-app.md, Fout → oorzaak)`
  - `✓ .env.local exists; ports taken over (pg <pg>, web <web>)`
  - `✗ .env.local exists with ports that do not match: <sleutels>` / `→ not overwritten; ask the owner for the port change`
  - `✗ .env.local not readable or without <sleutels>` / `→ run poorten outside the sandbox, or pass db-bewijs --pg <port> from the handover of the owner`
  - `· resuming: check SETUP-PROGRESS.md (skipped)`
  - `✗ remote template points to <url>, expected <url>` / `→ stop and put it to the owner (docs/nieuwe-app.md, 5.1)`
  - `✗ PG port unknown` / `→ first poorten, or pass --pg <port>`
  - build step 2:
    - `✗ --repo <repo> is not the origin of this working tree` / `→ run from ~/code/<slug>`
    - `✗ main on GitHub does not have the rename commit above the koppel merge yet` / `→ first the push by the owner (docs/nieuwe-app.md, 6.1)`
    - usage (exit code 2, followed by the usage line): `✗ nieuwe-app: --repo <owner>/<slug> is missing or invalid` (with ` (<repo>)` after it if `--repo` is given) and `✗ nieuwe-app: --beschrijving is longer than 350 characters (<n>)`
    - `✗ no git repo` / `→ run from ~/code/<slug>`
    - `✓ --repo <repo> is the origin of this working tree`
    - `✓ main on GitHub has the rename commit above the koppel merge`
    - `✗ main on GitHub cannot be read: <eerste regel van de gh-melding>` (if `gh` succeeds but the response is unreadable: `no JSON`, `no parents in the answer` or `no sha in parents` instead of the gh message) / `→ check gh auth status and the network; run repo-instellingen again`
    - `✓ merge settings set: merge commit and squash on, rebase and auto-merge off, branch deleted after the merge` (with `--beschrijving`: `; description set` after it)
    - `✓ workflow permissions set: read only, no PR approval`
    - `✓ Actions settings set: on, all actions, on full SHA`
    - `✗ merge settings not set: <eerste regel van de gh-melding>` / `→ check gh auth status and the network; run repo-instellingen again`
    - `✗ workflow permissions not set: <eerste regel van de gh-melding>` / `→ check gh auth status and the network; run repo-instellingen again`
    - `✗ Actions settings not set: <eerste regel van de gh-melding>` / `→ check gh auth status and the network; run repo-instellingen again`
    - `✗ .claude/decisions.json: requiredChecks is missing or empty` / `→ run from ~/code/<slug>; if it persists, ask the owner`
    - a code without a text of its own (can only happen on an error in the script): `✗ <code>: <details>` / `→ check gh auth status and run again; if it persists, ask the owner`
    - `✗ sha_pinning_required unknown` / `→ Settings → Actions → General → Require actions to be pinned to a full-length commit SHA`
    - `--controleer` without findings: `✓ ruleset main equal to scripts/github-ruleset.sh` and `✓ repo settings equal to docs/nieuwe-app.md 6.2`
    - `RULESETS_NIET_BESCHIKBAAR`: `✗ GitHub gives no rulesets on <repo>: a private repo needs GitHub Pro or Team` / `→ the owner chooses Pro, an organisation with Team, or public; then they run scripts/github-ruleset.sh <repo> (docs/nieuwe-app.md, 6.2)`
    - `GEEN_RULESET`: `✗ no ruleset main on <repo>` / `→ the owner runs scripts/github-ruleset.sh <repo> (docs/nieuwe-app.md, 6.2)`
    - `RULESET_NIET_ACTIEF`: `✗ ruleset main is not active on the default branch: <details>` / `→ the owner runs scripts/github-ruleset.sh <repo> again (docs/nieuwe-app.md, 6.2)`
    - `BYPASS`: `✗ ruleset main has a bypass: <details>` / `→ the owner runs scripts/github-ruleset.sh <repo> again (docs/nieuwe-app.md, 6.2)`
    - `REGELS`: `✗ rules of ruleset main differ: <details>` / `→ the owner runs scripts/github-ruleset.sh <repo> again (docs/nieuwe-app.md, 6.2)`
    - `CHECKS`: `✗ required checks on main differ from requiredChecks: <details>` / `→ the owner runs scripts/github-ruleset.sh <repo> again (docs/nieuwe-app.md, 6.2)`
    - `RULESET_ONLEESBAAR`: `✗ ruleset main cannot be read: <details>` / `→ check gh auth status and run again; if it persists, ask the owner`
    - `MERGE_METHODEN`: `✗ merge settings differ: <details>` / `→ node scripts/kit/nieuwe-app.mjs repo-instellingen --repo <repo>`
    - `WORKFLOW_RECHTEN`: `✗ workflow permissions differ: <details>` / `→ node scripts/kit/nieuwe-app.mjs repo-instellingen --repo <repo>`
    - `ACTIONS`: `✗ Actions settings differ: <details>` / `→ node scripts/kit/nieuwe-app.mjs repo-instellingen --repo <repo>`
    - `SHA_PINNING_ONBEKEND`: the line `✗ sha_pinning_required unknown` above, with the same fix
    - `INSTELLINGEN_ONLEESBAAR`: `✗ repo settings cannot be read: <details>` / `→ check gh auth status and run again; if it persists, ask the owner`
  - doctor: `✗ .env.local: port in <sleutel> does not match <poortsleutel>` / `→ node scripts/kit/nieuwe-app.mjs poorten; change .env.local only with the owner's approval`
  - dev: `✗ port <poort> (<API_PORT|WEB_PORT>) is in use` / `→ stop the other pnpm dev, or choose ports with node scripts/kit/nieuwe-app.mjs poorten`

## Acceptance criteria

Build step 1: AC-1 to AC-8 and AC-11 to AC-18. Build step 2: AC-9, AC-10, AC-19, the `repo-instellingen` parts of AC-1
and AC-5 and the 6.2 sentence of AC-15.

- **nieuwe-app-script/AC-1** — Given a `PATH` with fake `docker`, `pnpm`, `npm`, `sudo` that write a marker file, when every subcommand (also with `--dry-run`) runs on a fixture, then the marker file does not exist afterwards; and the static imports of `nieuwe-app.mjs` have only the prefix `node:`, with no dynamic `import()`. Test: `test/scripts/nieuwe-app.test.ts`
- **nieuwe-app-script/AC-2** — Given every subcommand in a fixture repo (also from a subfolder), then afterwards `<git-root>/.template/nieuwe-app-<deelcommando>.json` exists with `schema` 1, `head` equal to `git rev-parse HEAD` after the run, `uitslag` matching the exit code (0 ↔ `ok`), per step `id`, `status`, `melding`, `herstel`; on an error `herstel` is not null; `git check-ignore .template/x` succeeds in the template. Given `preflight` in a folder outside a git repo (with `HOME` pointing to a temporary folder), then the file is in `$HOME/setup/.template/` with `head` null and not in the worktree. Given an old result file of `poorten` and `poorten --onbekend`, then the exit code is 2 and the file no longer exists; given an unknown subcommand, then exit code 2, the usage line and no new file under `.template/`; given an option with an invalid value, then exit code 2 with the reason and the usage line. Test: `test/scripts/nieuwe-app.test.ts`
- **nieuwe-app-script/AC-3** — Withdrawn by ADR 0133 (`koppel` is gone; the starter needs no link). Was: Given a fresh fixture (one parentless commit, tree equal to a fake `template/main`), when `koppel` runs, then `HEAD` has two parents, `git diff HEAD~1 --stat` is empty, the push URL of `template` is `DISABLED` and the commit is `chore: link to template (<korte sha>)`; a second run ends with 0 and `· already linked to template/main (skipped)`, also after an extra rename commit above the merge. Given a fixture that already has a remote `template` with the right URL and push URL `DISABLED` but no merge, then `koppel` connects with exit code 0; with another URL exit code 1 and `HEAD` unchanged. Test: `test/scripts/nieuwe-app-koppel.test.ts`
- **nieuwe-app-script/AC-4** — Withdrawn by ADR 0133 (`koppel` is gone). Was: Given a fixture whose tree deviates from `template/main`, or with a dirty worktree, or with two commits of its own, when `koppel` runs, then the exit code is 1, the matching `✗` text is in the output and `git rev-parse HEAD` is unchanged. Test: `test/scripts/nieuwe-app-koppel.test.ts`
- **nieuwe-app-script/AC-5** — Given `--dry-run` with `poorten --env`, then `HEAD`, the remotes (`git remote -v`), the refs under `refs/remotes/`, `.env.local` and the `gh` calls with `-X PUT`, `POST` or `repo edit` (stub log) are equal to before the run; only `FETCH_HEAD` may change. Given a `--dry-run` that fails (`db-bewijs` without `--pg`), then exit code 1, `uitslag` `fout` and `dryRun` true. Test: `test/scripts/nieuwe-app-poorten.test.ts`, `test/scripts/nieuwe-app.test.ts`
- **nieuwe-app-script/AC-6** — Given a taken port 54324 (a listener of the test itself, or an injected free function), when `poorten` chooses without `.env.local`, then all five ports are `basis + 10` and `origin` is `http://localhost:5183`; if all ten sets are taken, then exit code 1 with `✗ no free port set between +0 and +90`. Given a machine with IPv6 and a listener only on `[::1]:5173`, then `poorten` does not choose +0. Test: `test/scripts/nieuwe-app-poorten.test.ts`
- **nieuwe-app-script/AC-7** — Given the template's `.env.example` and chosen ports +10, when `poorten --env` runs without `.env.local`, then `.env.local` differs from `.env.example` only in the lines of the keys from How it works step 6, and the URLs keep protocol, host, user, password and path. Test: `test/scripts/nieuwe-app-poorten.test.ts`
- **nieuwe-app-script/AC-8** — Given an existing `.env.local` with ports +10 and taken default ports (the app's own stack is running), when `poorten --env` or `poorten` runs, then `gegevens.pg` is 54332 (and `.template/nieuwe-app-poorten.json` says so too), the exit code is 0 and `.env.local` is byte-identical. Given a `.env.local` in which the port in `DATABASE_URL` does not equal `PG_PORT`, then exit code 1 with `✗ .env.local exists with ports that do not match: DATABASE_URL`, the file is byte-identical and the output contains no value from the file except key names and port numbers. Test: `test/scripts/nieuwe-app-poorten.test.ts`
- **nieuwe-app-script/AC-9** — Withdrawn by ADR 0133 (`repo-instellingen` is gone; `docs/nieuwe-app.md` sets the settings with `gh`). Was: (build step 2) Given a `gh` stub, when `repo-instellingen --repo a/b` runs with another `origin`, or with `main` without the shape rename commit above connect merge, then exit code 1 with the matching text and no writing `gh` call (`-X`, `--method`, `--input`, `-f`, `-F`, `repo edit`) in the stub log; with `--controleer` and the same `main` not the shape error. Given a correct `origin` and `main` shape (stub: `commits/main` with one parent, `commits/<sha van die ouder>` with two; no call with `main~1`), without `--dry-run` and with `--beschrijving x`, then the stub log holds exactly one `repo edit a/b` with `--enable-merge-commit`, `--enable-squash-merge`, `--enable-rebase-merge=false`, `--delete-branch-on-merge`, `--enable-auto-merge=false` and `--description=x`, and the two `-X PUT` calls on `actions/permissions/workflow` and `actions/permissions` with the fields from How it works item 7, with the three `✓ … set` lines. Failure paths: if `repo edit` or one of the PUTs fails, then the `✗ … not set: <eerste stderr-regel>` and `→` line of that step, exit code 1 and after that call no further writing call in the stub log; if the PUT on `actions/permissions` fails with `sha_pinning_required` in stderr, then `✗ sha_pinning_required unknown` with its fix; a 404 on `commits/main` gives the shape error; another error (for example HTTP 500) on `commits/main` gives `✗ main on GitHub cannot be read: …` and no writing call. A `--beschrijving` of 351 characters gives exit code 2 with `✗ nieuwe-app: --beschrijving is longer than 350 characters (351)` and no `gh` call. Test: `test/scripts/nieuwe-app-repo-instellingen.test.ts`
- **nieuwe-app-script/AC-10** — Withdrawn by ADR 0133 (old-app-route-removed/AC-8 to AC-11). Was: (build step 2) Given a `gh` stub on `PATH` that gives one deviation per finding code from How it works item 7 (a ruleset list that fails with "Upgrade to GitHub Pro", no ruleset `main`, `enforcement` `disabled`, a non-empty `bypass_actors`, `current_user_can_bypass` `always`, `require_code_owner_review` true, a check list with one name more or fewer than `requiredChecks`, an unreadable rules API, `allow_rebase_merge` true, `default_workflow_permissions` `write`, `allowed_actions` `selected`, no `sha_pinning_required`, a failing `actions/permissions`), when `repo-instellingen --repo a/b --controleer` runs, then exit code 1, the `✗` and `→` line of that code from Reuse and UX, a step `fout` with that code as `id` (lowercase, `-`) in `.template/nieuwe-app-repo-instellingen.json`, no text with "de eigenaar merget" or `--bypass-beheerder`, and no writing `gh` call in the stub log; with a ruleset equal to the payload of `scripts/github-ruleset.sh` (with `current_user_can_bypass` `never`) and settings equal to playbook 6.2 exit code 0 with the steps `ruleset` and `instellingen` ok, also if `main` has more commits than rename commit and connect merge. And `git diff origin/main -- scripts/kit/pr-merge.mjs` is empty in the PR of build step 2 (evidence in the PR). Test: `test/scripts/nieuwe-app-repo-instellingen.test.ts`
- **nieuwe-app-script/AC-11** — Given a `psql` stub that gives the expected output from playbook 8 per assertion, when `db-bewijs --pg 54332` runs, then the six steps are ok and every call uses port 54332; if the stub gives `t` for `geen-superuser`, then that step is an error and the exit code is 1. Without `--pg` and without a ports file: `✗ PG port unknown`, and `.env.local` has not been opened (file with mode 000 in the fixture). Test: `test/scripts/nieuwe-app-db-bewijs.test.ts`
- **nieuwe-app-script/AC-12** — Given fixtures for `/etc/os-release`, `/proc/1/comm`, the inotify limit, worktree, `PATH` and `gh` (through environment variables for tests only, such as `DOCTOR_OS_RELEASE`), when `preflight` runs, then `os` is an error on Ubuntu 22.04 and on macOS (`✗ operating system not supported: …`), `pad` an error under `/mnt/c`, `systemd` an error in WSL without `systemd` as PID 1, `tools` an error without `psql` on `PATH` (with `psql` in the message), `inotify` an error at 8192, `gh-login` an error without scope `workflow`, `template` an error with `is_template` false, and outside a repo it checks the starter named in `START-NIEUWE-APP.md`, not the repo of the download links, and is the error `starter unknown: …` when that file or that sentence is missing, `plan` an error on `null` with `--zichtbaarheid private`, and `poorten` skipped (exit code stays 0) with a taken 5173; `slug` is an error if `~/code/<slug>` exists with another `origin` and skipped with `· resuming: check SETUP-PROGRESS.md (skipped)` if that `origin` is `<login>/<slug>`; with a valid fixture exit code 0. Test: `test/scripts/nieuwe-app.test.ts`
- **nieuwe-app-script/AC-13** — Given `scripts/doctor.sh` with a `.env.local` in which the port in `DATABASE_URL` does not equal `PG_PORT`, then the doctor ends with exit 1 and `✗ .env.local: port in DATABASE_URL does not match PG_PORT`, and `.template/doctor-full.json` (or `-machine`) has `uitslag` `fout`; `--quick` writes no file and leaves an existing file in place. Given an old `.template/doctor-full.json` with `uitslag` `ok` and a doctor that aborts before the count (in the test a stub on `PATH` that makes a command outside an `ok`/`fail` check fail), then the exit code is ≠ 0 and the file then says `fout` with a new `tijd`. Test: `test/scripts/doctor-resultaat.test.ts`
- **nieuwe-app-script/AC-14** — Given a taken `WEB_PORT` (also a listener only on `[::1]` if the machine has IPv6), when `scripts/dev.mjs` starts, then it stops with exit 1 and `✗ port <poort> (WEB_PORT) is in use` before a `docker compose` call (fake `docker` on `PATH` only logs `info`). Given `WEB_PORT=5183` in `.env.local` and a taken 5173, then it does not stop at the port check. Test: `test/scripts/dev.test.ts`
- **nieuwe-app-script/AC-15** — Given `docs/nieuwe-app.md`, then 7.1 and 8 name the subcommand and the result file instead of the command blocks; `docs/nieuwe-app.md` contains the freshness rule from How it works item 3, the Node rule from How it works item 1 (also in the exception of "You install no toolchain"), the Windows invocation with `wsl.exe -d <distro> -- bash -lc "cd ~/… && …nieuwe-app.mjs…"`, guidance, hand-offs and the error table; the hard rule about `.env.local` names `node ~/setup/nieuwe-app.mjs poorten --env` and no longer `cp` or "`.env.example` noemt ze niet"; "Een template-update binnenhalen" is still there as a heading; and the three headings from How it works item 10 are in `docs/app-naslag.md`, which names `scripts/kit/ruleset-controle.mjs` as the check of ruleset and settings. `pnpm leespad` shows the kind `playbook` with target value 35 KB; the measured size is in the PR as evidence and no test demands that limit (ADR 0065 point 2). Test: `test/docs/nieuwe-app-script-docs.test.ts`, `test/rails/leesbudget-playbook.test.ts`
- **nieuwe-app-script/AC-16** — Given `.env.example`, then `API_PORT=8787` and `WEB_PORT=5173` are in it (OV-6), the header line names `node scripts/kit/nieuwe-app.mjs poorten --env` as the source of `.env.local` and of another port set (no longer "pnpm dev schrijft .env.local"), and `test/scripts/app-start-docs.test.ts` keeps the five ports and the keys of How it works step 6 equal to the script. Test: `test/docs/nieuwe-app-script-docs.test.ts`
- **nieuwe-app-script/AC-17** — Given an old `.template/doctor-machine.json` with `uitslag` `ok` and a fake `mise` on `PATH` that ends with 1 on `install`, when `scripts/bootstrap.sh` runs, then the exit code is ≠ 0, `.template/doctor-machine.json` no longer exists afterwards and `.template/bootstrap.json` says `uitslag` `fout`, `mise-trust` `ok`, `mise-install` `fout` with a fix that is not null, and `pnpm-install`, `lefthook`, `doctor-machine` `overgeslagen`. Test: `test/scripts/bootstrap.test.ts`
- **nieuwe-app-script/AC-18** — Given a `.env.local` that is empty, that lacks `SMTP_PORT`, or that is not readable (mode 000), when `poorten` or `poorten --env` runs, then exit code 1 with `✗ .env.local not readable or without …`, the result file has no `gegevens.pg`, `.env.local` is byte-identical (or untouched), and a `db-bewijs` run afterwards without `--pg` says `✗ PG port unknown`. Test: `test/scripts/nieuwe-app-poorten.test.ts`
- **nieuwe-app-script/AC-19** — (build step 2) Given the payload that `scripts/github-ruleset.sh` writes with a `gh` stub (like `test/scripts/github-ruleset.test.ts`), supplemented with `id` and `current_user_can_bypass` `never` as the stub's response to `repos/<repo>/rulesets/<id>`, when `controleerRuleset` runs with `requiredChecks` from `.claude/decisions.json`, then the list is empty; and for every ruleset code from How it works item 7 one deviation gives exactly that code, once, with the `details` from How it works item 7 (empty for `RULESETS_NIET_BESCHIKBAAR` and `GEEN_RULESET`, the endpoint or the field name for `RULESET_ONLEESBAAR`, otherwise the deviating name), and a missing field follows the precedence rule; a check in `required_status_checks` without `integration_id` gives exactly `RULESET_ONLEESBAAR` with `required_status_checks.integration_id` and no `CHECKS`. An extra ruleset named `main` with `source_type` `Organization` and an extra field `required_reviewers` or `do_not_enforce_on_create` do not change the outcome. Given settings equal to playbook 6.2, then `controleerInstellingen` gives an empty list, per settings code one deviation gives exactly that code, and a missing `sha_pinning_required` gives only `SHA_PINNING_ONBEKEND`. No `details` contains a value from a response. Every `gh` call of both functions starts with `api` and contains no `-X`, `--method`, `--input`, `-f`, `-F` or `--field`; a `gh` that fails or gives no JSON yields the `…_ONLEESBAAR` code without an exception; the module has only static imports with the prefix `node:`. Test: `test/scripts/ruleset-controle.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Resumption after 7.3 while the app's own stack is running | `.env.local` exists: `poorten` takes over the ports from it and chooses nothing (How it works item 6, AC-8) | n/a |
| `.env.local` masked, empty or unreadable (sandbox of an app session) | error, no fallback to the default ports; `db-bewijs` only with `--pg` (How it works item 6, AC-18) | n/a |
| `scripts/bootstrap.sh` or doctor aborts halfway | the old result file was deleted at the start; `.template/bootstrap.json` names the failing step (AC-13, AC-17) | n/a |
| Result file from an earlier run or commit | does not count: `head` or `tijd` does not match (freshness, How it works item 3) | n/a |
| Wrong usage (exit code 2) | no result file; its own old file is gone (How it works item 3, AC-2) | n/a |
| Agent in Windows mode (PowerShell or Git Bash) | invocation and reading through `wsl.exe … bash -lc "cd ~/… && …"` (How it works item 1, AC-15) | n/a |
| An old stack of the same slug takes the ports (no `.env.local` yet) | `poorten` shifts; the leftover check (docker) stays in the playbook with the owner or the setup agent as now | n/a |
| Another app has the same ports but is not running | not visible; `pnpm dev` and doctor only report it at the start (AC-14) | n/a |
| GitHub is still creating the repo (empty clone) | outside the script; playbook 4.3 stays (OV-1) | n/a |
| `gh` without network | step error with the `gh` message as fix context; nothing written. With `--controleer`: `RULESET_ONLEESBAAR` and `INSTELLINGEN_ONLEESBAAR` with the endpoint, without the `gh` message (How it works item 7) | n/a |
| Ruleset set with `scripts/github-ruleset.sh --zonder-codeql` | error `CHECKS` (the codeql checks are missing); expected until the app configuration is decided | n/a |
| Only an org ruleset on `main` (no ruleset of the repo) | `GEEN_RULESET`: `--controleer` counts only `source_type` `Repository` (How it works item 7) | n/a |
| `--controleer` on a ruleset with a bypass (old `--bypass-beheerder` or set by hand) | always error `BYPASS`; fix: the owner runs `scripts/github-ruleset.sh <repo>` again (ADR 0093 point 2) | n/a |
| `--controleer` on a private repo without Pro/Team, or without ruleset `main` | error `RULESETS_NIET_BESCHIKBAAR` or `GEEN_RULESET`, exit code 1; the owner chooses Pro, Team or public (OV-9) | n/a |
| Ruleset or settings cannot be read (permissions, network, other response) | error `…_ONLEESBAAR`, never ok (How it works item 7) | n/a |
| Test session (playbook 9.2) still open | outside the script: only observable by the owner | n/a |

## Also affects

- **Build step 1, new:** `scripts/kit/nieuwe-app.mjs`, `docs/app-naslag.md`, `test/scripts/nieuwe-app.test.ts`,
  `test/scripts/bootstrap.test.ts`, `test/scripts/dev.test.ts`.
- **Build step 1, changed:** `scripts/doctor.sh` (+ `test/scripts/doctor.test.ts`), `scripts/bootstrap.sh`, `scripts/dev.mjs`,
  `.env.example` (OV-6, also the header line), `.gitignore`, `docs/nieuwe-app.md` (How it works item 10; also the hard rules "You install
  no toolchain" and "`.env.local` only created with `cp` from `.env.example`"), `START-NIEUWE-APP.md` (step 6 fetches the
  script, OV-3), `scripts/kit/leespad.mjs` (kind `playbook`) with `test/rails/leesbudget.test.ts`,
  `docs/template-changelog.md` (`[Unreleased]`: moved reference, `API_PORT`/`WEB_PORT` in `.env.example`),
  and the existing tests `test/docs/start-nieuwe-app.test.ts`, `test/scripts/app-start-docs.test.ts` and
  `test/scripts/github-ruleset.test.ts` if the check list in the playbook moves (change with a reason in the PR, R-TEST-02).
- **Not in build step 1:** the section "Een template-update binnenhalen" and the references to it (`scripts/check-snapshot.sh`,
  `docs/template/specs/template-update.md`, `docs/template-changelog.md`) stay unchanged (How it works item 10);
  `scripts/kit/pr-merge.mjs` (`besluit-pr`).
- **Build step 2** (`repo-instellingen`, critical work): `scripts/kit/nieuwe-app.mjs`, `scripts/kit/ruleset-controle.mjs`
  (new), `test/scripts/nieuwe-app.test.ts` (AC-1, changed with a reason), `test/scripts/nieuwe-app-repo-instellingen.test.ts`
  (new), `test/scripts/ruleset-controle.test.ts` (new), `test/scripts/helpers/gh-stub.ts` (new) with
  `test/scripts/github-ruleset.test.ts` (changed with a reason: shared helper), `docs/nieuwe-app.md` 6.2 (also the sentence "Of de ruleset blijft
  staan, controleert niets …") with `test/docs/nieuwe-app-script-docs.test.ts`, and a fragment in
  `docs/template-changelog.d/` (kind `toegevoegd`). Not: `scripts/kit/pr-merge.mjs`, `scripts/github-ruleset.sh`.
  `scripts/check-github.mjs` (new) from roadmap ST-01 does not exist yet; if it is built, it imports
  `scripts/kit/ruleset-controle.mjs` (new) with texts of its own and shares the check with `--controleer`, which stays.
  It can later pass the expectation (for example org rulesets) as a parameter; not in this build step.
- R-WORK-25 stays unchanged (OV-2, OV-3): the exception for Node with a pinned version already exists for the
  rename script and gets a second script.
- Protected paths: `scripts/**` and `.env.example` (`voorReview`, owner approval), `docs/nieuwe-app.md` and `test/**` (`gate`).
- Not touched: `check:migrations`, `check:secdef`, `test:db`/policies, `test/security/resources.ts`, permission tests — no
  migration, function, table, route or permission.

## Out of scope

- Docker in the script, the leftover check and cleaning up the leftovers (stays with the owner and the playbook).
- Toolchain, the steps of `scripts/bootstrap.sh` itself (only its result file is in scope), the first push, setting `scripts/github-ruleset.sh`, the GitHub App.
- Checking that the test session of 9.2 has been closed (#561 point 3), browser, login and MFA checks.
- Rewriting "Een template-update binnenhalen" (parallel spec template-release).
- macOS (OV-7), a `pnpm` script in `package.json` (pnpm does not exist yet during the setup).

## Test plan

- `test/scripts/nieuwe-app.test.ts` (unit, fixture repos in `mkdtempSync`, stubs for `gh`, `psql`, `docker`, `pnpm`,
  `npm`, `sudo` on `PATH`) and the sub-files per subcommand: AC-1 to AC-8, AC-11, AC-12 and AC-18; the port choice as an
  exported function with an injected free function, plus one test with a real listener.
- Build step 2: `test/scripts/nieuwe-app-repo-instellingen.test.ts` (new) (fixture repo with `origin`, `gh` stub on `PATH` that
  gives a JSON fixture per endpoint and logs every call): AC-5 (the `repo-instellingen` part), AC-9, AC-10.
  `test/scripts/ruleset-controle.test.ts` (new) (unit, injected `gh`): AC-19; the expected ruleset is the payload that
  `scripts/github-ruleset.sh` writes in the test, not a copy, so that a change to that script without a matching
  change to the module turns red. The `gh` stub and the capture of that payload (now not exported in
  `test/scripts/github-ruleset.test.ts:50-79`) move to one shared helper `test/scripts/helpers/gh-stub.ts`
  (new), which `github-ruleset.test.ts`, `ruleset-controle.test.ts` and `nieuwe-app-repo-instellingen.test.ts` import;
  no second copy (change of `github-ruleset.test.ts` with a reason in the PR, R-TEST-02). Before the tests the developer puts down `scripts/kit/ruleset-controle.mjs` (new) as a
  stub with the final exports and an empty list as the outcome, so that a test fails on an assertion.
- `test/scripts/doctor-resultaat.test.ts`: AC-13. `test/scripts/dev.test.ts` with fake `docker`: AC-14.
  `test/scripts/bootstrap.test.ts` with fake `mise`, `pnpm` and doctor on `PATH` in a fixture copy: AC-17.
- The IPv6 cases of AC-6 and AC-14 with an injected bind function that reports `[::1]:5173` as taken, so that they can also fail on
  a machine without IPv6; `dev.mjs` imports the free function from `scripts/poorten.mjs`, and
  `test/scripts/poorten-module.test.ts` keeps it equal to the copy in `nieuwe-app.mjs`, so that there is one free rule.
- AC-15 and AC-16: a docs test that reads the playbook, `docs/app-naslag.md`, `.env.example` and the script, without a size limit;
  `test/rails/leesbudget.test.ts` tests that the kind `playbook` exists. The size itself: output of `pnpm leespad` in the PR.
- Negative evidence in the PR: AC-4, AC-18 and (build step 2) AC-9 with the red output.

## Open questions

All decided by the owner (question prompt): OV-1 to OV-7 on 2026-11-18, as recommended; OV-8 and OV-9 on 2026-11-26.

- **OV-1** ✅ decided 2026-11-18 — Build step 1: `preflight`, `koppel`, `poorten`, `db-bewijs` and the result files of
  doctor and bootstrap; `repo-instellingen` (AC-9, AC-10, 6.2 in AC-15) in build step 2, critical work. The spec stays
  `goedgekeurd` after the PR of build step 1 and only gets `gebouwd` after build step 2. `kloon` (4.3) only if a round shows
  that 4.3 often fails.
- **OV-2** ✅ decided 2026-11-18 — The agent only runs the subcommands; bootstrap, stack, push and ruleset stay with the
  owner. No ADR, no change to R-WORK-25.
- **OV-3** ✅ decided 2026-11-18 — `START-NIEUWE-APP.md` step 6 fetches the script into `~/setup`; before the clone the
  agent runs it with `mise exec node@<versie uit mise.toml van template/main> --`; the exception in "You install no
  toolchain" names it next to the rename script (only Node, only the pinned version); after 4.3 only the copy in
  the repo. A broader exception first needs an ADR.
- **OV-4** ✅ decided 2026-11-18 — `.template/` at the git root, in `.gitignore`; outside a repo `~/setup/.template/`
  (How it works item 3).
- **OV-5** ✅ decided 2026-11-18 — Size target ≤ 35 KB for the playbook, as a metric in `pnpm leespad` (kind `playbook`),
  no red check; the reference to a document of its own (How it works item 10; "Een template-update binnenhalen" stays in build step 1).
- **OV-6** ✅ decided 2026-11-18 — `API_PORT=8787` and `WEB_PORT=5173` in `.env.example`, with an adjusted header line.
- **OV-7** ✅ decided 2026-11-18 — macOS out of scope; `preflight` reports it as not supported.
- **OV-8** ✅ decided 2026-11-26 — `--controleer` uses a new, reusable read-only module
  `scripts/kit/ruleset-controle.mjs` (new), the start of `scripts/check-github.mjs` (new) from ST-01; `repo-instellingen` loads it with
  a dynamic `import()` only in that path (OV-3). The module gives codes, the scripts make the texts (How it works item 7).
- **OV-9** ✅ decided 2026-11-26 — No ruleset `main` (for example a private repo without Pro/Team) is an error,
  exit code 1; fix: the owner chooses Pro, an organisation with Team, or public (playbook 6.2).
