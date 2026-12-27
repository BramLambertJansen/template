---
status: approved
namespace: starter-build-check
template: mini
---

# The production build is its own required check in an app

Route: ultra (`starter/github/**` decides what guards `main` of an app). Source: ticket 62, `docs/plans/backlog/framework-refactor-tickets/62-first-real-update.md`, second item; the owner said yes to the plan on 27 December 2026.

## Goal

In an app from the starter a failed production build is called `build` and not `typecheck`, and kit release 0.7.0 adds one required check, so that ticket 62 can show that step for real.

- **`starter/github/workflows/ci.yml`**: `build` joins the matrix of job `fast`, after `typecheck`. The step `if: matrix.check == 'typecheck'` with `run: pnpm build` and its comment go (`:60-62`). Nothing else in the file changes.
- **`starter/github/ruleset.json`**: `{ "context": "build", "integration_id": 15368 }`, after `typecheck`.
- A type error turns both `typecheck` and `build` red, because `build` starts with `tsc -b`; a fault in the bundle turns `build` red and no longer `typecheck`; `image` builds the web app too, so it can be red as well. The price is one more job per run.

Out of scope: the CI of the template itself, `starter/package.json`, `scripts/kit/kit-pr-text.mjs`, and the ruleset steps in the text of the update PR (spec `kit-update-text`, "The ruleset"; they come with its next piece). Until then the changelog fragment below carries those steps.

## Roles and who sees what

No users or permissions of an app. `permissions: read-all` of the workflow stays. Only the owner changes a live ruleset, in the starter and in an app; an agent never does.

## Routes and error codes

n/a — no routes.

## Copy the shape of

- `test/scripts/starter-layers.test.ts` — "is declared as a check script, a CI job and a required check": the files to read. Its pattern is too loose for AC-1: read the block of job `fast` and count.
- `test/support/absence.ts` — `expectAbsent` with `recognizes`, for AC-2.

## Acceptance criteria

- **starter-build-check/AC-1** — Given `starter/github/workflows/ci.yml`, then `build` stands exactly once in the matrix of job `fast`, and in no other matrix. Test: `test/scripts/starter-build-check.test.ts` (new)
- **starter-build-check/AC-2** — Given that file, then it has no `pnpm build` and no `matrix.check == 'typecheck'` (today `:60-62`), also not in a comment: `build` runs only through `pnpm "$SCRIPT"`, as the matrix entry of AC-1. Test: `test/scripts/starter-build-check.test.ts` (new)
- **starter-build-check/AC-3** — Given `starter/github/ruleset.json`, then `build` stands exactly once in the required checks, with `integration_id` 15368. Test: `test/scripts/starter-build-check.test.ts` (new)

What the two scripts run is pinned already, word for word: `starter-hollow-scripts/AC-6` (`test/scripts/starter-started-scripts.test.ts`). `typecheck` has no `vite build`, so a fault in the bundle cannot turn it red.

**Existing tests: none changes.** Searched `starter/github`, `ruleset.json`, `pnpm build`, `matrix.check` and `check: \[` in `test/`. These stay as they are and must stay green:

- `check-kit/AC-34` (`test/scripts/starter-assemble.test.ts`): the job names of the workflows on a PR are exactly the required checks. It is red when only one of the two files changes.
- `check-kit-shared/AC-40` (`test/scripts/check-kit-real.test.ts`): `build` is in its list already. The reason moves from the line `pnpm build` in the workflow to the required check (`tiedScripts` in `scripts/kit/kit-merged.mjs`), so apps lose no freedom.
- `test/rails/vereiste-checks.test.ts` and `test/rails/ci-in-delen.test.ts` read the template's own `ci.yml`, which does not change.

## Reuse and UX

- Existing components: n/a — no screen.
- States per screen: n/a — no screen.
- Focus order and keyboard: n/a — no screen.
- All visible text verbatim: the two texts below.

**1. `docs/operations/kit-release.md`**, a paragraph at the end of "A release". Today the page says only for `check:kit` how a check becomes required in the starter.

```markdown
**A release that adds another required check.** GitHub does not ask for it on the release PR yet: before step 4 the owner looks that it is green there. After step 4 the owner adds it in the starter: Settings, Rules, Rulesets, `main`, "Require status checks to pass", with source GitHub Actions. Not earlier: `main` does not have the job yet, so every other PR would wait for it. Not with `scripts/github-ruleset.mjs` while `check:kit` is not required there: that writes the whole file, so also `check:kit`. Afterwards the second command under "The kit check in the starter" lists the new check with `15368`.
```

**2. The changelog fragment**, `docs/template-changelog.d/claude-project-thread-yc7yv4.md`:

```markdown
---
kind: changed
---

- In an app the production build is its own required check `build`. It was a step inside `typecheck`, so a failed build had the wrong name (spec `starter-build-check`, `starter/github/workflows/ci.yml`, `starter/github/ruleset.json`).

### When updating

- Before landing: the update adds the required check `build`. The owner looks that `build` is green on its PR: GitHub does not ask for it yet.
- After landing: once the update is on `main`, the owner makes `build` required on GitHub: in a checkout of `main` after `git pull`, run `node scripts/github-ruleset.mjs <owner>/<repo>`. Earlier, every other PR would wait for a check that `main` does not have. That command writes the whole `.github/ruleset.json`: when `check:kit` was taken out of the required checks because it does not start, add only `build` by hand (Settings, Rules, Rulesets, `main`, source GitHub Actions).
- A PR that was open before the update waits for `build` until `main` is merged into it.
- An own workflow with a job named `build` gives that job another name first: two checks with one name cannot be told apart.
```

**No other text changes.** `starter/docs/landing-boundary.md` stays true: it names no list of checks, "Setup" step 2 asks for equal names, and "Updating the kit" step 8 sends the owner to the steps of the update PR. `starter/docs/gouden-pad.md` lists the evidence a builder runs, "or the CI result"; `build` comes with that.

## Data changes (with grants)

n/a — no database.

## Open questions

None. The order of the live ruleset (after landing) follows from spec `kit-update-text`, "The ruleset".
