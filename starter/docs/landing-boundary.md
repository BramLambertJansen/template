# Landing boundary (app setup)

Who may land what in an app, and how GitHub enforces it (starter design section 6, decisions 5, 6 and 9).

- **Owner lands:** any PR that touches a path in `.github/CODEOWNERS`: migrations, `src/shared/permissions.ts`, auth,
  integrations, money paths, `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `.npmrc`, `mise.toml`,
  `.claude/**`, `.github/**`, the merge script and the ruleset setup. Dependency bumps (Renovate) therefore wait for
  the owner.
- **Main session lands:** every other PR, with `pnpm pr:merge <number>` (`scripts/kit/pr-merge.mjs`).

## Files and where they go

| In `starter/` | In the app |
|---|---|
| `github/CODEOWNERS` | `.github/CODEOWNERS` (replace `@OWNER`; add the money paths from the app ADR) |
| `github/ruleset.json` | `.github/ruleset.json` |
| `scripts/github-ruleset.mjs` | `scripts/github-ruleset.mjs` |
| `scripts/kit/pr-merge.mjs` | `scripts/kit/pr-merge.mjs`, plus package script `"pr:merge": "node scripts/kit/pr-merge.mjs"` |

## Agent identity (machine user)

Setup requires a separate GitHub account for the agent, a machine user. The agent must not work under the owner's
account: GitHub does not count an author's own approval, so with the owner as author and sole code owner, a PR on an
owner path could never be approved and never land. The app records this choice in an ADR.

1. Create a second GitHub account for the agent (a machine user, not a GitHub App).
2. Invite it as a collaborator on the repo with write access (not admin).
3. Give the agent a fine-grained personal access token of that account, scoped to this repository only, with
   Contents and Pull requests read/write and Checks read, and no Workflows permission. Without it GitHub refuses a
   push that creates or changes `.github/workflows/*`; otherwise a workflow on a branch could post fake green check
   runs as GitHub Actions (app 15368) and read Actions secrets.
4. Log the agent's `gh` in with that token. The agent's environment holds no owner credentials (no owner credential
   helper, no owner SSH key).
5. Keep deploy secrets in environments limited to `main`, with the owner as required reviewer. The repository itself
   holds no repository-level Actions secrets (only environment secrets limited to `main`), and workflows that run PR
   code keep a read-only `GITHUB_TOKEN` (no `checks: write`).
6. The owner stays the sole code owner and approves owner-path PRs; the ruleset (code owner review, no bypass) is unchanged.

Remaining risk: the agent can still push any branch and change non-workflow files, so a PR outside the owner paths is
only as safe as CI and review of its code; and a leaked agent token can do everything the scope allows (open PRs,
push branches, read checks). It cannot approve for the owner, change workflows, or change the ruleset.

## Setup (owner, once)

1. Fill `@OWNER` and the money paths in `.github/CODEOWNERS`; merge that through the first PR.
2. Make the job names in `.github/workflows/` equal to the `context` names in `.github/ruleset.json`.
3. Run `node scripts/github-ruleset.mjs <owner>/<repo>` with your own `gh` login. It refuses a ruleset with a bypass
   actor, without code owner review, or with a check that is not from GitHub Actions; running again updates it.
4. Check on GitHub (Settings, Rules) that the ruleset `main` is active.
5. Run `gh api repos/<owner>/<repo>/codeowners/errors` and expect an empty `errors` list; an unreplaced `@OWNER` or
   another bad line shows up here.

The ruleset: no delete or force push on `main`, PR required, squash only, resolved conversations, the listed checks
required, and `require_code_owner_review` with zero required approvals. There is no catch-all line in CODEOWNERS, so a
PR outside the owner paths needs no review, while a PR on an owner path cannot complete without the owner, even with an
edited script. `bypass_actors` stays empty.

CodeQL is off by default: private repos need GitHub Advanced Security for it. `.github/workflows/codeql.yml` runs only
by hand, and the ruleset requires no codeql check. To switch it on (GHAS enabled, or a public repo), follow the header of
that workflow and record it in an app ADR.

Verify once after setup: open a PR that touches `db/migrations/` and confirm GitHub blocks completion until the owner
approves (from the owner's account, not the agent's), and that a PR outside the owner paths is mergeable with green checks only. Zero required approvals combined with
code owner review is the expected GitHub behaviour (review only where an owner path is touched); if GitHub instead
asks every PR for review, set the count in `ruleset.json` back and report it.

## The merge script

`pnpm pr:merge <number>` reads everything through the GitHub API and writes nothing unless all conditions hold. It
refuses (exit 1, one line per reason) when:

- the PR is not open, is a draft, has a base other than `main`, comes from a fork, or its head is not the local `HEAD`;
- GitHub's `mergeable_state` is not `clean` (red or missing checks, missing review, conflicts);
- a required check of the ruleset on `main` has no successful latest run on the head;
- a changed file (or the old name of a rename) matches a CODEOWNERS pattern on the tip of `main`, or the fixed floor in
  the script (`db/migrations/`, `src/shared/permissions.ts`, `package.json`, `pnpm-lock.yaml`,
  `pnpm-workspace.yaml`, `.npmrc`, `mise.toml`, both scripts, `.github/`, `.claude/`); the floor holds even if the
  PR rewrites CODEOWNERS;
- the file list or CODEOWNERS cannot be read, or the list is incomplete (GitHub caps it at 3000 files).

Otherwise it squashes with the head SHA as condition, so a later push cannot slip in. It does not check that `main` is
green; CI on `main` is followed after the merge. Tests: `test/starter/landing-boundary.test.ts` (a fake `api`, no real
GitHub calls).

Later step (the guard hook lands in another lane): the hook will allow this script and still refuse `gh pr merge` and merges through `gh api` (refusal table row 28).

Without a ruleset on `main` the script refuses every merge: it reads the required checks from the ruleset, and an empty list is a refusal.
