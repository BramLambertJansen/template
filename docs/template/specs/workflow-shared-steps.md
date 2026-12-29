---
status: approved
namespace: workflow-shared-steps
---

# Shared steps in ci.yml stand once

Route: ultra (`.github/**`). Source: `docs/roadmap.md`, ST-14 point 4; candidate 18 in `docs/plans/backlog/framework-refactor.md` §9.

## Goal

The four blocks below, which `.github/workflows/ci.yml` now repeats word for word, stand there once, while the jobs, their names, the required checks and what each job runs stay exactly the same.

- Four blocks: toolchain (`jdx/mise-action` with `install_args: node pnpm`, 5 times), store path (`id: pnpm-store`, 5), store cache (`actions/cache`, 5), cage script (bubblewrap, AppArmor, `kooi.mjs --proef`, 3).
- The first use, in `gate-fast-part`, holds the anchor and the comment. The three steps are anchored whole: `- &node-pnpm`, `- &pnpm-store`, `- &pnpm-cache`, each alone on its line with the step below it, because on the same line as a key YAML gives the anchor to the key. Later uses are `- *<name>`.
- Of the cage only the script is shared, `run: &cage |` and `run: *cage`, because `early-tests` has its own `if`. Never an anchor for `permissions`, `env`, `if` or secrets, and no merge key (`<<`): GitHub does not support it.

## Roles and who sees what

n/a — no users or permissions; `permissions: read-all` stays.

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no routes.

## Integration

n/a — no new external service; GitHub Actions reads anchors since 2025-09-18 (<https://github.blog/changelog/2025-09-18-actions-yaml-anchors-and-non-public-workflow-templates/>).

## Copy the shape of

- `test/rails/app-path-table-kit.ts` — a helper next to the tests in `test/rails` that use it.

## Reuse and UX

n/a — no screen. New helper `test/rails/workflow-text.ts`: `export function expandAliases(text: string): string`. It returns the text as if every alias were written out, anchors removed; comments are not repeated. It reads lines, because no YAML package is a dependency.

## Acceptance criteria

AC-1, AC-2, AC-6 and AC-7 hold in the template (`inTemplate`); an app may write its own workflows as it likes.

- **workflow-shared-steps/AC-1** — Given `ci.yml` without its comment lines, then `install_args: node pnpm`, `id: pnpm-store`, `uses: actions/cache@` and `apt-get install -y -q bubblewrap` each stand in it exactly once. Fails now (5, 5, 5, 3); "fails now" means red on the present code. Test: `test/rails/workflow-shared-steps.test.ts`
- **workflow-shared-steps/AC-2** — Given `ci.yml` through `expandAliases`, then these jobs have, after the checkout and before their own steps, exactly these steps with their full text: `gate-fast-part` and `new-resource-part` toolchain, cage, store path, store cache, `pnpm install --frozen-lockfile`; `early-tests` the same, with `if: matrix.part == 'unit'` on the cage only; `gate-slow-part` and `image-build` the same without the cage. The expected text stands in the test, not taken from `ci.yml`. Guard, so green once the helper exists: a dropped, swapped or wrong alias is red. Test: `test/rails/workflow-shared-steps.test.ts`
- **workflow-shared-steps/AC-3** — Given a text with `- &name` and its step, then `- *name`, and `run: &name |` and its script, then `run: *name` (each also as `- run:`, and mixed: the anchor as `- run: &x |`, the alias as `run: *x` under `- if:`), then `expandAliases` returns exactly the written-out text. A text without anchors comes back unchanged, also with `&&` in an `if`, a quoted `'0 3 * * *'`, `&x` or `*x` inside a plain value (`run: ls *x`), and `&x`, `*x` or `<<` in a comment or a script. Fails now (no helper). Test: `test/rails/workflow-text.test.ts`
- **workflow-shared-steps/AC-4** — `expandAliases` throws, with the name and line number, on an alias whose name has no anchor above it, on a name defined twice, and on an alias in another column than its anchor: for a step the column of the dash, for a script the column of the key `run` (so `      - run:` and `        run:` are the same column); one case each, the last for both forms. Fails now. Test: `test/rails/workflow-text.test.ts`
- **workflow-shared-steps/AC-5** — `expandAliases` throws, with the line number, on every other usual form; one case each: `- &x uses: a/b@v1`, `name: &x value`, `run: &x >`, `with: *x`, `[*x]`, `{ a: *x }`, `<<: *x`, and an anchor inside an anchored step. Fails now. Test: `test/rails/workflow-text.test.ts`
- **workflow-shared-steps/AC-6** — The anchors in `ci.yml` are exactly `node-pnpm`, `cage`, `pnpm-store`, `pnpm-cache`, `expandAliases` accepts the file, and nothing that looks like an anchor, alias or merge key is left in it. Fails now. Test: `test/rails/workflow-shared-steps.test.ts`
- **workflow-shared-steps/AC-7** — Every other file in `.github/workflows` and `starter/github/workflows` comes back unchanged from `expandAliases` and holds nothing that looks like an anchor, alias or merge key. Guard. Test: `test/rails/workflow-shared-steps.test.ts`
- **workflow-shared-steps/AC-8** — Given a script under `run: &x |`, then `yamlSpans` in `scripts/kit/invariance-literals.mjs` reads it as shell and gives the same literals as under `run: |`, in both modes. Fails now: the lines are read as YAML values. Test: `test/rails/workflow-shared-steps.test.ts`
- **workflow-shared-steps/AC-9** — Given a `#` comment in a script under `run: &x |`, then `scripts/kit/invariance-scan.mjs` finds it, as under `run: |`. Fails now. Test: `test/rails/workflow-shared-steps.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Someone changes a shared step for one job | The change reaches every job that uses it; a job that must differ writes its step out, and AC-1 and AC-2 change with it | n/a |

## Also affects

Tried on a throwaway copy with the new `ci.yml`: of the 70 test files that name a workflow, 5 turn red.

- Six tests read the shared steps per job, two of them only for what must be absent (`docs-lane-ci`, `een-proefkopie`): unexpanded they stay green but see less. Only the line that reads `ci.yml` changes, to `expandAliases(…)`; every assertion stays, and all are green on the expanded text: `test/rails/docs-lane-ci.test.ts`, `test/scripts/one-trial-copy.test.ts`, `test/rails/ci-in-parts.test.ts`, `test/rails/ci-store-cache.test.ts` (only for `ci.yml`, not the other workflows), `test/rails/early-tests-ci.test.ts`, `test/rails/required-checks.test.ts`.
- `test/scripts/english-strings-v.test.ts` (withdrawn) turns red on the cage script, through the reader of AC-8. The reader is fixed, the test stays; with both fixes the 48 test files around the language readers are green.
- Unchanged and green: `kooi-gate-fast` (its job holds the anchor), `gate-slow-ci`, `meting-stuurt`, `ci-scan`, `brief-gate`, `budget`, `floor-gate` (all in `test/rails/`), `github-ruleset`, `starter-versions` (in `test/scripts/`). `scripts/kit/starter-versions.mjs` needs no change: `uses:` on its own line is a form it knows.
- `test/rails/action-pins.test.ts` (floor) stays as it is. It still judges every `uses:`. It does not see `run: &cage |` as the start of a script, so a `uses:` line in there would count as an action of the folder; the cage script has none.
- `docs/template/specs/kit-and-app-parts.md` cites lines 69-72, 124 and 165 of `ci.yml`: set them to the new lines. `docs/roadmap.md` ST-14, no box to tick: point 4 says what is done (`ci.yml`, with anchors), that the triple SHA block in `guard.yml` is already gone, and that the mise steps of the other workflows stay as they are; point 7(b) keeps only the three `.gitkeep` files in `.claude`; both name that they were taken out of the parking (OV-4). Candidate 18 in `docs/plans/backlog/framework-refactor.md` §9 says the same in short. A fragment in `docs/template-changelog.d`. No effect on `check:migrations`, `check:secdef`, `test:db`, `test/security/app/resources.ts` or permission tests.

## Out of scope

- `guard.yml`, the other workflows, the checkout steps, and `- run: pnpm install --frozen-lockfile` (one line, stays written out). Also `starter/github/workflows/ci.yml`, with the same duplicates: a possible follow-up once this form has proven itself.
- The `.gitkeep` files in `.claude/agents`, `.claude/hooks` and `.claude/skills` (own approval of the owner), and those that keep an empty folder.

## Test plan

- Unit: AC-1 to AC-9, the six changed tests, `action-pins`, `kooi-gate-fast`, `starter-versions` and `english-strings-v`.
- One-off, output in the PR: a YAML parser reads the old and the new `ci.yml` as equal data. The trial copy gave equal data, 387 lines became 336.
- CI of the PR itself runs the new `ci.yml`: all required checks appear under their old names. The CodeQL job for `actions` is green too, and its log has no parse or extraction warning on `ci.yml`.
  After landing, the next Renovate run still finds the pins of `mise-action` and `actions/cache` in `ci.yml`. Not tried beforehand.
- Remove `.github/workflows/.gitkeep` (withdrawn), `scripts/.gitkeep` (withdrawn) and `src/core/web/ui/.gitkeep` (withdrawn); `git ls-files` shows other files in each folder.

## Open questions

The main session took these choices for an unattended run; the owner can overrule them at landing.

- **OV-1 ✅ decided** — Anchors inside `ci.yml`, not the composite action that the roadmap names. Old and new are provably the same data, and no new file appears that the pin check, `starter-versions.mjs`, `signals.mjs` and `check:budget` must learn to read. Drawback: an alias sends the reader to another job; hence only whole identical steps and the cage script.
- **OV-2 ✅ decided** — The three superfluous `.gitkeep` files outside `.claude` go in the same PR, because the same candidate names them.
- **OV-3 ✅ decided** — The helper stands in `test/rails`, not `test/support`: `.kit/starter.json` ships that whole folder to apps, which have no use for it.
- **OV-4 ✅ decided** — Points 4 and 7(b) of ST-14 leave the parking of `docs/roadmap.md` (until phase 9 of the English conversion) now; the rest of ST-14 stays parked. The refactor plan puts this work at the start of G, no text here still has to be translated, and the owner lands the PR. ADR 0116 needs no revision: its line on ST-14 is planning, and the roadmap records the exception.
