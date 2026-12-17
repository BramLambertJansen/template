# Landing boundary (app setup)

Who may land what in an app, and how GitHub enforces it (starter design section 6, decisions 5, 6 and 9).

- **Owner lands:** any PR that touches a path in `.github/CODEOWNERS`: migrations, `src/shared/permissions.ts`, auth,
  integrations, money paths, `.claude/**`, `.github/**`, the merge script and the ruleset setup.
- **Main session lands:** every other PR, with `pnpm pr:merge <number>` (`scripts/kit/pr-merge.mjs`).

## Files and where they go

| In `starter/` | In the app |
|---|---|
| `github/CODEOWNERS` | `.github/CODEOWNERS` (replace `@OWNER`; add the money paths from the app ADR) |
| `github/ruleset.json` | `.github/ruleset.json` |
| `scripts/github-ruleset.mjs` | `scripts/github-ruleset.mjs` |
| `scripts/kit/pr-merge.mjs` | `scripts/kit/pr-merge.mjs`, plus package script `"pr:merge": "node scripts/kit/pr-merge.mjs"` |

## Setup (owner, once)

1. Fill `@OWNER` and the money paths in `.github/CODEOWNERS`; merge that through the first PR.
2. Make the job names in `.github/workflows/` equal to the `context` names in `.github/ruleset.json`.
3. Run `node scripts/github-ruleset.mjs <owner>/<repo>` with your own `gh` login. It refuses a ruleset with a bypass
   actor, without code owner review, or with a check that is not from GitHub Actions; running again updates it.
4. Check on GitHub (Settings, Rules) that the ruleset `main` is active.

The ruleset: no delete or force push on `main`, PR required, squash only, resolved conversations, the listed checks
required, and `require_code_owner_review` with zero required approvals. There is no catch-all line in CODEOWNERS, so a
PR outside the owner paths needs no review, while a PR on an owner path cannot complete without the owner, even with an
edited script. `bypass_actors` stays empty.

Verify once after setup: open a PR that touches `db/migrations/` and confirm GitHub blocks completion until the owner
approves, and that a PR outside the owner paths is mergeable with green checks only. Zero required approvals combined with
code owner review is the expected GitHub behaviour (review only where an owner path is touched); if GitHub instead
asks every PR for review, set the count in `ruleset.json` back and report it.

## The merge script

`pnpm pr:merge <number>` reads everything through the GitHub API and writes nothing unless all conditions hold. It
refuses (exit 1, one line per reason) when:

- the PR is not open, is a draft, has a base other than `main`, comes from a fork, or its head is not the local `HEAD`;
- GitHub's `mergeable_state` is not `clean` (red or missing checks, missing review, behind, conflicts);
- a required check of the ruleset on `main` has no successful latest run on the head;
- a changed file (or the old name of a rename) matches a CODEOWNERS pattern on the tip of `main`, or the fixed floor in
  the script (migrations, permissions, CODEOWNERS, ruleset, the script itself, `.claude/`); the floor holds even if the
  PR rewrites CODEOWNERS;
- the file list or CODEOWNERS cannot be read, or the list is incomplete (GitHub caps it at 3000 files).

Otherwise it squashes with the head SHA as condition, so a later push cannot slip in. It does not check that `main` is
green; CI on `main` is followed after the merge. Tests: `test/starter/landing-boundary.test.ts` (a fake `api`, no real
GitHub calls).

The guard hook allows this script and still refuses `gh pr merge` and merges through `gh api` (refusal table row 28).
