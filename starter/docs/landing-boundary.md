# Landing boundary (app setup)

Who may land what in an app, and what actually enforces it (starter design section 6, decisions 5, 6, 9 and 10).

- **Owner lands:** any PR that touches a path in `.github/CODEOWNERS`: migrations, `src/shared/permissions.ts`,
  `src/shared/roles.ts`, the registration of the account module (`src/shared/account.ts`, `src/web/lib/account.ts`),
  auth, integrations, money paths, the security lists of the app (`test/security/app/`, `db/tests/app/`), the style book
  (`docs/design/style-book.md`), the folders of the kit (`.kit/`, `src/core/`, `scripts/kit/`, `rails/`, `db/init/`), `package.json`, `pnpm-lock.yaml`,
  `pnpm-workspace.yaml`, `osv-scanner.toml`, `.npmrc`, `mise.toml`, `.claude/**`, `.github/**`, `AGENTS.md`,
  `CLAUDE*.md`, `docs/app-skills/**` and the ruleset setup.
  Dependency bumps (Renovate) therefore wait for the owner. So does an ordinary added row in a security list, such as
  one for a new resource.
- **Owner lands too:** every PR that touches another file of the kit, or that removes or renames a test. The merge
  script sees both.
- **Owner lands too:** every PR on route ultra, and every full PR that adds or changes behaviour, also without such a path; the merge script does not
  see this.
- **Main session lands:** every other PR, with `pnpm pr:merge <number>` (`scripts/kit/pr-merge.mjs`).

## Files and where they go

| In `starter/` | In the app |
|---|---|
| `github/CODEOWNERS` | `.github/CODEOWNERS` (replace `@OWNER`; add the money paths from the app ADR) |
| `github/ruleset.json` | `.github/ruleset.json` |
| `scripts/github-ruleset.mjs` | `scripts/github-ruleset.mjs` |
| `scripts/kit/pr-merge.mjs` | `scripts/kit/pr-merge.mjs`, plus package script `"pr:merge": "node scripts/kit/pr-merge.mjs"` |

## Agent identity

Decision (owner, 17 December 2026): apps use no separate machine user. The agent works under the builder's (owner's)
own GitHub account, so the owner has no second account or token to manage.

GitHub does not count a PR author's own approval. With the agent acting as the owner, a ruleset that requires code owner
review would block every owner-path PR forever, and `bypass_actors` stays empty. So the ruleset does not require code
owner review.

GitHub does not enforce the owner boundary. The hook and the merge script stop mistakes. The owner reviewing and landing owner-path PRs in the GitHub UI is the real control.

- `pnpm pr:merge` refuses a PR that touches a path in `.github/CODEOWNERS` or its fixed floor (see "The merge script").
- The guard hook refuses merges through `gh`, whether by the PR command or the API.
- It refuses to start `scripts/github-ruleset.mjs`, by its path or as `github:ruleset`, for every role: only the owner changes what `main` demands. Reading the file stays allowed.
- `CODEOWNERS` stays: it marks the owner paths for the merge script.
- Landing an owner-path PR: the owner reviews it, then merges it in the GitHub UI (squash).

Remaining risk, stated plainly:

1. The agent can edit its local copy of `scripts/kit/pr-merge.mjs` (the guard does not protect it) and land an
   owner-path PR. The script and the hook catch mistakes; they are not a boundary.
2. The agent has the owner's admin rights. It can change or delete the ruleset, so "`bypass_actors` stays empty" holds
   only until someone edits it. The guard hook refuses `gh api` calls to `rulesets`, but that is a mistake catcher too.
3. The agent can push a change to `.github/workflows/*` (the fine-grained token without the Workflows permission is
   gone), and a workflow on a branch could post fake green check runs as GitHub Actions (app 15368). The same goes for an own workflow whose job has the name of a required check: `check:kit` does not see it, so the owner looks at job names in a PR on `.github/workflows/`.
4. Deploy secrets in environments limited to `main` with a required reviewer no longer work as a control: the
   reviewer would be the agent's own account. Do not count on it. The repository holds no repository-level Actions
   secrets, and workflows that run PR code keep a read-only `GITHUB_TOKEN` (no `checks: write`), but both are settings
   the agent could change.
5. A PR outside the owner paths is only as safe as CI and review of its code.
6. The tests of the app itself are guarded by the merge script only, not by CI: a red check would stop the owner too.
   The script sees a test that is removed or renamed, not one that stays and tests less. The reviewer looks at that.
7. In a public repository where `check:kit` does not start, the merge script is the only guard on the files of the kit.
   It does not see an own config that hides one of them, such as an eslint.config.js in a folder: the owner looks for
   those.

## Setup (owner, once)

Every new clone first runs `scripts/bootstrap.sh`: toolchain, packages and the git hooks of `lefthook.yml`. In a cloud session the environment runs `scripts/cloud-setup.sh` instead (`README.md`).

1. Fill `@OWNER` and the money paths in `.github/CODEOWNERS`; merge that through the first PR. The accounts named there are also the only ones that can ask an
   agent for something in an issue, PR or comment.
2. Make the job names in `.github/workflows/` equal to the `context` names in `.github/ruleset.json`.
3. In a public repository: first allow `check:kit` to start ("When check:kit does not start"). Then run `node scripts/github-ruleset.mjs <owner>/<repo>` with your own `gh` login. It refuses a ruleset with a bypass
   actor or with a check that is not from GitHub Actions; running again updates it.
4. Check on GitHub (Settings, Rules) that the ruleset `main` is active.
5. Run `gh api repos/<owner>/<repo>/codeowners/errors` and expect an empty `errors` list; an unreplaced `@OWNER` or
   another bad line shows up here.
6. Switch Renovate on: install the [Renovate app](https://github.com/apps/renovate) for this repository. It reports a new kit release in a PR that only names the new tag. Never land that PR: `check:kit` stays red on it, and it closes itself once the update is on `main`.
   That holds only outside silent mode, in which Renovate runs but makes no PR and no issue. After installing, open `https://developer.mend.io/github/<owner>/<repo>`. Whatever the page shows, turn **Silent mode** off and **Automated PRs** on under Settings, save, and start a run under **Actions**. Then the issue "Dependency Dashboard" appears in the repository: that proves that silent mode is off, not more. No such issue: check that Issues is on in the repository, and send the agent what the page shows.

The ruleset: no delete or force push on `main`, PR required, squash only, resolved conversations and the listed checks
required, with zero required approvals and no code owner review. The payload has no bypass actors; see "Agent
identity" for why that is not a lasting guarantee. The owner boundary is not in the ruleset.

CodeQL is off by default: private repos need GitHub Advanced Security for it. `.github/workflows/codeql.yml` runs only
by hand, and the ruleset requires no codeql check. To switch it on (GHAS enabled, or a public repo), follow the header of
that workflow and record it in an app ADR.

Verify once after setup: open a PR that touches `db/migrations/` and confirm that `pnpm pr:merge <number>` refuses it
(owner path) and that you can land it yourself in the GitHub UI once the checks are green; then confirm that a PR
outside the owner paths merges with `pnpm pr:merge` on green checks only.

## The kit check

`check:kit` (`.github/workflows/kit.yml`) is a required check: it proves that no file of the kit and no part of the kit in a shared file was edited. It runs with the workflow and the script of `main`, never those of the PR. It combines the PR with `main` and compares the
result with the kit release that `.kit/owned.json` names, taken from the starter repository. The comparison itself comes from that release.

Compared:

- `.kit/owned.json`, the birth card: it is what the release gives, and the birth hash of an own file never changes;
- every file of the kit: the same content and the same executable bit;
- the folders `src/core/`, `scripts/kit/`, `rails/` and `.claude/hooks/`: they hold only files of the kit;
- the places where mise reads its configuration, such as `mise.local.toml` and `.config/mise/`: only the `mise.toml` of the kit, because another file could change the tools that this check runs with;
- the release: never an older one, and never other content under the same tag;
- the four files that app and kit share: `package.json`, `pnpm-workspace.yaml`, `osv-scanner.toml` and `.github/ruleset.json`. Yours are the name and description, own packages, newer versions of the kit's packages, own scripts, entries in the lists for exceptions, and own required checks. The rest is the kit's;
- the scripts that a required check, a git hook or the landing runs, and that nothing runs by itself around them;
- own configs that hide one of the kit, such as an `eslint.config.js` or a `package.json` in a folder, or `lefthook-local.yml`.

`check:migrations` takes a migration of the kit that is older than yours because the birth card has it. That counts only together with a green `check:kit`, which proves the card.

Not compared: the generated files except `src/core/api/db/schema.ts`. Their own commands make them. Without docker, `pnpm schema:from-ci` takes the two schema files from the CI log; the green `check:snapshot` after that proves them.

In the starter repository itself the check builds that release from the kit and compares every file: nothing there is the app's own.

When it is red, the log names each file. Put a kit file back as the release has it, or the key, line or entry of the kit in a shared file, and put your own change beside it, in a file of the app, under a name of its own, or in an extension (`docs/app-skills/`). When the kit lacks something, report it as a kit lesson; do not patch it here.
A red one that says it could not fetch or could not finish proves nothing: run it again.

## Updating the kit

`pnpm kit:update <tag>` shows what an update to a newer kit release would do, and everything that stands in its way. It writes nothing. With `--apply` behind it, the update becomes one commit on the new branch `kit-update/<tag>`, or nothing changes. Your own branch and files stay as they are.

1. `git fetch origin main`, and a new branch from it.
2. `pnpm kit:update template-v<x.y.z>`, with a tag of the starter repository.
3. Solve each block on that branch, commit, and run it again. A block that only the kit can solve says so: wait for a newer release.
4. `pnpm kit:update template-v<x.y.z> --apply`. An agent asks the owner first, every time.
5. `git switch kit-update/template-v<x.y.z>`. It changes `.claude/`, which a sandbox refuses: then the owner does it in a terminal of their own. Start a new session after it. When the switch stopped halfway, the guard can refuse every command because its reader is missing: the owner runs `git restore --staged --worktree .claude/hooks` in that terminal.
6. Run the commands under "Make again after the update", from top to bottom, and commit what they change.
7. Open a PR. Its body has your own words first, then the text of `git show refs/kit-update-text/template-v<x.y.z>:pr.md`, with `<owner>/<repo>` filled in. When a check is red, that text and `git show refs/kit-update-text/template-v<x.y.z>:seed-files.diff` say what the kit changed: solve it in a commit of its own on this branch.
8. The owner does the steps under "Before landing", lands it, and does those under "After landing". The update is complete when all required checks are green and it is on `main`.

The command fetches both releases from the starter repository and runs the script of the new one. It first checks that the release you have is still the same, and that the new one fits its own birth card. It cannot prove who made the new one.

When the update changes a file that the git hooks start, such as `lefthook.yml`, the guard asks at each commit and push of an agent on that branch. That is meant so, and it ends once the update is on `main` and fetched.

## When check:kit does not start

The run of `kit` ends as `startup_failure` without a job, and the PR waits for a required check that never comes. Seen in the starter repository on 26 December 2026.
The cause: since 2 December 2026 GitHub [blocks workflows on `pull_request_target` by default in public repositories](https://blog.github.com/changelog/2026-12-02-github-actions-will-block-pull-request-target-by-default-in-affected-public-repo/), and `check:kit` is one. It does not do so in private ones.

1. The owner allows it: Settings, Actions, Policies, an active policy for only `.github/workflows/kit.yml` that allows the event `pull_request_target`. This worked in a public app on 27 December 2026. Allow no other workflow: this one runs no code of the PR, has no secrets and may only read.
   GitHub copies no settings to a new repository, so each public app does this itself.
2. Push to the PR again. `check:kit` appears among its checks: done.
3. It still does not appear: open the run on GitHub, read what it says and report it as a kit lesson. Until that is solved, the owner may take `check:kit` out of the required checks (step 1 of "When check:kit is broken on main"). Then only the merge script guards the files of the kit, and nothing sees an own config that hides one of them.
   Once it starts, step 3 there makes it required again.

## When check:kit is broken on main

The check runs from `main`. With a broken `.kit/owned.json`, `scripts/kit/check-kit.mjs`, `scripts/kit/kit-card.mjs`, `scripts/kit/kit-release.mjs`, `mise.toml` or `.github/workflows/kit.yml` there, the PR that repairs it is red too, or gets no check at all. Only the owner can solve that:

1. GitHub, Settings, Rules, Rulesets, `main`: take `check:kit` out of the required checks.
2. Land the PR that puts the file back as the kit release has it.
3. In a checkout of that `main`: `node scripts/github-ruleset.mjs <owner>/<repo>`. It writes the whole `.github/ruleset.json` to GitHub, so `check:kit` is required again. The owner runs it: the guard hook refuses the script to every agent.

In the starter repository itself step 2 is the next release PR, because a repair is made in the kit; only an edited birth card is put back with a PR of its own.

## The merge script

`pnpm pr:merge <number>` reads everything through the GitHub API and writes nothing unless all conditions hold. It
refuses (exit 1, one line per reason) when:

- the PR is not open, is a draft, has a base other than `main`, comes from a fork, or its head is not the local `HEAD`;
- the head branch starts with `release/template-v`: a kit release is the owner's. This stops a mistake and is no boundary: an agent can edit its copy of the script or push the same commit under another name;
- GitHub's `mergeable_state` is not `clean` (red or missing checks, missing review, conflicts);
- a required check of the ruleset on `main` has no successful latest run on the head;
- a changed file (or the old name of a rename) matches a CODEOWNERS pattern on the tip of `main`, or the fixed floor in
  the script (`db/migrations/`, `db/init/`, `src/shared/permissions.ts`, `src/shared/roles.ts`, `src/shared/account.ts`,
  `src/web/lib/account.ts`, `test/security/app/`, `db/tests/app/`, `docs/design/style-book.md`, `.kit/`, `src/core/`, `scripts/kit/` and
  `scripts/github-ruleset.mjs`, `rails/`, `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `osv-scanner.toml`,
  `.npmrc`, `mise.toml`, `.github/`, every `.claude/`, `AGENTS.md` and `CLAUDE*.md`, `docs/app-skills/`); the floor
  holds even if the PR rewrites CODEOWNERS, and capitals make no difference;
- a changed file (or the old name of a rename) is a file of the kit: a key of `kitFiles` in `.kit/owned.json` on the
  tip of `main`. Capitals make no difference;
- a test is removed or renamed, also to another test name: a name with `.test.` or `.spec.`, or a `.sql` or `.psql`
  file in `db/tests/`;
- the file list, CODEOWNERS or `.kit/owned.json` cannot be read, the list is incomplete (GitHub caps it at 3000
  files), or `.kit/owned.json` names no file of the kit.

Otherwise it squashes with the head SHA as condition, so a later push cannot slip in. It does not check that `main` is
green; CI on `main` is followed after the merge. Tests: `test/starter/landing-boundary.test.ts` and
`test/starter/landing-floor.test.ts` (both in the template; a fake `api`, no real GitHub calls).

Later step (the guard hook lands in another lane): the hook will allow this script and still refuse `gh pr merge` and merges through `gh api` (refusal table row 28).

Without a ruleset on `main` the script refuses every merge: it reads the required checks from the ruleset, and an empty list is a refusal.
