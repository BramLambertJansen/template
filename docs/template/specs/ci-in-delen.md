---
status: approved # #503
namespace: ci-in-delen
---

# The slow CI jobs in parts

## Goal

A PR run takes about 4 minutes instead of 5,6, because `gate:fast`, `check:new-resource` and `ui:check` run in CI in
parts side by side, with the same gates, the same tests and the same required check names
([ADR 0076](../adr/0076-ci-in-delen.md)).

**Check against framework §1.** Trigger: request of the owner (3 November 2026) and the measurement in ADR 0076. No new
dependency. No check disappears or is skipped; R-CI-08 stays the same. It touches the shape of required checks,
hence a decision PR.

**Revision 2026-12-03.** The owner asked to bring the slowest CI job to about 240 s or less with exactly the same tests.
Measured in run 47091146314 (after the cheaper test hashing): `ui:check 1/2` 289 s, `ui:check 2/2` 281 s, `test:db` 221 s,
every other job within 3:40; about 70–75 s of each part is fixed overhead (install, image build, stack). Run 47098107588
showed the file-contiguous e2e halves can differ by 100 s (342 s against 242 s). Hence three e2e parts and two `test:db`
parts (Werking 4), at about 2 × 70 s extra runner time per run.

**Revision withdrawn 2026-12-03 (owner decision).** Built and measured in #1140 and #1141: the PR wait did not get
noticeably shorter (whole run 294 s before, 259–370 s after), the two extra parts cost about 140 s of runner time per run,
and every e2e part ran into the CPU of the runner (API, Vite, Postgres and two browsers on four cores): with an even file
split each part still took 236–263 s and a heavy axe test exceeded its timeout. So `ui:check` is back in two parts and
`test:db` in one (Werking 4); AC-9 lapses. Real gains come from faster tests, not from more parts.

## Roles and who sees what

| Role | Does | May not |
|---|---|---|
| CI | runs every part on every PR and every push to `main`; the summarizing job is the required check | skip a part on the basis of the diff, except in the docs lane (spec `docs-lane`) |
| developer / main session | runs `pnpm gate:fast` locally without choosing a part (everything), or one part to replay a red CI result | report a green part as a green gate |
| owner | merges the build PR and decides on the fallback (ADR 0076 point 7) | — |

## Data changes (with grants)

n/a: no migration, table or policy.

## Routes and error codes

n/a: no API route, permission or error code.

| Method | Path | Permission | Error codes |
|---|---|---|---|

## Integration

n/a — no external service.

| Method | Path template | Timeout | Retryable | Schema | Error code |
|---|---|---|---|---|---|

## Copy the shape of

- `.github/workflows/ci.yml`: the jobs `gate-slow-part` (matrix, `fail-fast: false`, name with the part) and `gate-slow`
  (name of the required check, `needs`, `if: always()`, red unless `success`).
- `scripts/kit/gate-fast.mjs`: `banen()` and `gateFast()`; the part choice filters the list before `banen()`.

## Reuse and UX

- Reused: `snelleGates()` from `scripts/kit/gate-fast.mjs` (on the registry in `scripts/kit/gates.mjs`), `draaiProef()` and `genereer()` of `check:new-resource`,
  `vitest --shard` and Playwright `--shard`.
- All visible text verbatim:
  - unknown part: `✗ gate:fast: unknown shard <name>; pick checks, test-1 or test-2`
  - final line per part of gate:fast: `✓ gate:fast (<deel>) green` or `✗ gate:fast (<deel>) red: <scripts>`
  - final line per part of check:new-resource: `check:new-resource (<deel>): time-entries passes part <deel> of the fast checks of the starter`
    (ADR 0133)
  - summary red: `::error title=<check>::a part of <check> is <uitslag>`
- Focus order and keyboard: n/a, no UI.

### Werking (bindend)

1. **Parts of the fast suite.** `pnpm gate:fast --deel <naam>` knows three names: `checks` (every fast gate from the
   registry except `test:unit`, in the existing lanes), `test-1` and `test-2` (`test:unit` with `--shard=1/2` and `--shard=2/2`).
   Without `--deel` everything runs as now. The part definition is in one place (`scripts/kit/gate-fast.mjs`); `draaiProef()`
   uses the same one.
2. **CI for gate:fast.** Job `gate-fast-part` with `matrix.deel: [checks, test-1, test-2]`, name `gate:fast (${{ matrix.deel }})`,
   `fail-fast: false`, and `fetch-depth: 0` in every part (check:migrations, ratchet and the copy read the history). The cage step is in every part (the cage tests can fall in either half). `pnpm build`,
   `pnpm check:docs-drift` and `pnpm reading-path` (with `if: always()`) are only in part `checks`. Job `gate-fast` is named
   `gate:fast`, with `needs: gate-fast-part`, `if: always()` and red unless the result is `success`.
3. **check:new-resource.** `pnpm check:new-resource --deel <naam>` makes its own copy, the assembled starter (ADR 0133), runs
   the generator, then the chosen part of the fast checks of the starter (same names as step 1). Without `--deel` everything, as now. In CI a
   matrix job `check-new-resource-part` with name `check:new-resource (${{ matrix.deel }})` and a summarizing job
   `check:new-resource`, as in step 2.
4. **ui:check** (the revision of 2026-12-03 is withdrawn, see above). An environment variable `UI_SHARD` (`1/2` or `2/2`)
   reaches the ui runner through `compose.yaml` and becomes Playwright's `shard` option in `playwright.config.ts`; without
   it, everything runs. In CI the parts of `gate-slow-part` are `test:db`, `ui:check 1/2`, `ui:check 2/2` and
   `check:snapshot`, each with its own stack. The job `gate:slow` stays the required check.
5. **Not:** no cache of an earlier result, no `paths` filter, no job-level `if:` on a part and no skipping on the basis of the
   diff, except what the spec `docs-lane` fixes for a docs-only PR (ADR 0122); `requiredChecks`, the ruleset and `pr:verify` do not change.

## Acceptance criteria

- **ci-in-delen/AC-1** — Given the gate registry, the union of the gates of `checks`, `test-1` and `test-2` is
  exactly `snelleGates()`, and every gate is in exactly one part, except `test:unit`, which is in `test-1` and `test-2`. Test: `test/rails/ci-in-parts.test.ts`
- **ci-in-delen/AC-2** — Given the test projects `unit` and `web`, when `vitest list --shard=1/2` and `--shard=2/2` run,
  the union is exactly the list of `vitest list` without shard, and the two lists have no file in common. Test: `test/rails/ci-in-parts.test.ts`
- **ci-in-delen/AC-3** — Given `pnpm gate:fast` without `--deel`, it runs the same gates in the same order and
  lanes as before this spec (the existing tests of `gate-fast.mjs` stay green unchanged). Test: `test/rails/ci-in-parts.test.ts`
- **ci-in-delen/AC-4** — Given `--deel onbekend`, the exit code is ≠ 0 with the message from Reuse and UX, and
  no gate runs. Test: `test/rails/ci-in-parts.test.ts`
- **ci-in-delen/AC-5** — Given `.github/workflows/ci.yml`, the summarizing jobs are named `gate:fast`,
  `check:new-resource` and `gate:slow`, they have `needs` on their matrix job and `if: always()`, and they are red unless the
  result is `success` (`gate:slow` also accepts the skip that `docs-lane` decided, docs-lane/AC-6); the matrix jobs have
  `fail-fast: false`, no `paths` filter and no job-level `if:`, except the lane condition of `gate-slow-part`. Test: `test/rails/ci-in-parts.test.ts`
- **ci-in-delen/AC-6** — Given the matrix of `check-new-resource-part`, the parts are exactly `checks`, `test-1` and
  `test-2` (on a docs-only PR `checks`, docs-lane/AC-7), and `draaiProef()` uses the same part definition as `gate-fast.mjs`; a fixture in which a gate is red only in
  part `checks` makes only that part red (the red summary provides the negative evidence in the PR). Test: `test/rails/ci-in-parts.test.ts`
- **ci-in-delen/AC-7** — Given the matrix of `gate-slow-part`, the parts cover exactly the slow gates from the register,
  with `ui:check` in two halves; `playwright test --list` with `UI_SHARD` 1/2 and 2/2 gives together exactly the list
  without a part, without overlap; any other non-empty `UI_SHARD` fails instead of running everything or nothing. Test:
  `test/rails/ci-in-parts.test.ts`, `test/rails/gate-slow-ci.test.ts`
- **ci-in-delen/AC-8** — `requiredChecks` in `.claude/decisions.json` is unchanged; a job from `.github/workflows/` that is not
  in `requiredChecks` is a part of a required check with a summarizing job, or is in the deliberately non-required list
  (`NIET_VERPLICHT` in `test/scripts/github-ruleset.test.ts`: now `diff-guard`, `agent-merge`, `leerpunt-check`, `dependency-achterstand` and `toolchain`)
  (replaces the exception "the matrix parts of `gate:slow`" in `samenhang-checks-rollen/AC-1`). Test: `test/scripts/github-ruleset.test.ts`
- **ci-in-delen/AC-9** — Withdrawn by ADR 0076 (revision of point 4 withdrawn on 2026-12-03: `test:db` runs in one
  part again). Was: Given the int project, when Vitest splits its files with each `DB_DEEL` value from the matrix, the
  union is exactly the list without a part, without overlap, and no part is empty; and `scripts/runner.sh` runs pgTAP and
  the int runner with `DB_DEEL=1/2`, only the int runner with `2/2`, both without `DB_DEEL`, and nothing (exit code ≠ 0,
  with the message from Reuse and UX) with any other value or with `DB_DEEL` set for another suite. Test:
  `test/rails/ci-in-parts.test.ts`, `test/scripts/runner.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| A part is cancelled or skipped | the summary is red with the result | n/a |
| A new fast gate in the registry | falls automatically into part `checks` (AC-1 stays green) | n/a |
| A new test file | `vitest --shard` distributes it; AC-2 stays green | n/a |
| A test that only passes after another one in the same process | Vitest already isolates files; such a test now also fails locally with `vitest related` | n/a |
| In an app | the starter has its own CI (`starter/github/workflows/ci.yml`), without `check:new-resource` (ADR 0133) | n/a |

## Also affects

- Code: `scripts/kit/gate-fast.mjs` (`--deel`), `scripts/kit/check-new-resource.mjs` and the suite step in `draaiProef()`
  (`--deel`), `compose.yaml` (`UI_SHARD` to the ui runner), `playwright.config.ts` (`shard`), `.github/workflows/ci.yml`,
  `.claude/settings.json` (`pnpm gate:fast --deel *` next to `pnpm gate:fast`).
- Tests: new for AC-1 to AC-8; `test/rails/gate-slow-ci.test.ts` and `test/scripts/github-ruleset.test.ts` get the
  new matrix and the broader exception; `test/scripts/one-trial-copy.test.ts` (the run step moves to the
  matrix job), `test/rails/metrics-steer.test.ts` (`pnpm reading-path` is in `gate-fast-part`) and the contract comment in
  `test/scripts/check-app-init.test.ts` (withdrawn) (existing tests changed because this spec changes the behaviour, with the reason in the PR).
- Revision marker (R-CI-05): ADR 0073 point 1 (in this decision PR); spec `samenhang-checks-rollen` AC-1 (in the build PR,
  because a built spec only changes together with code, ADR 0062).
- Docs: `docs/operations/agent-doorloop.md` (reading the CI result per part), `docs/operations/testuitvoering.md`, `CHANGELOG.md`.
- Revision 2026-12-03 and its withdrawal the same day: `.github/workflows/ci.yml`, `playwright.config.ts`,
  `compose.yaml`, `scripts/runner.sh`, the tests `test/rails/ci-in-parts.test.ts`, `test/rails/gate-slow-ci.test.ts` and
  `test/scripts/runner.test.ts` are back as before the revision; ADR 0076 point 4, point 6 and Consequences;
  `docs/operations/testuitvoering.md`; changelog fragments.

## Out of scope

- Making the slowest harness tests faster (own PRs, R-TEST-02).
- A larger runner.
- Parts of `test:db` or `image`. (Tried in the revision of 2026-12-03 and withdrawn; see the note at the top.)
- More e2e parts, Playwright `fullyParallel` or a custom file split: measured in #1140 and #1141, none shortened the PR
  wait, because each part is bound by the CPU of the runner.

## Test plan

- Unit: AC-1, AC-3, AC-4 against `gate-fast.mjs`; AC-2 with `vitest list --filesOnly` (the builder checks that `list --shard` works in Vitest 5; otherwise they count the
  files from the JSON result of each part); AC-5 to AC-8 by reading `ci.yml` and `decisions.json`; AC-6 with the
  fixture of `check:new-resource`.
- Measurement in the build PR: the duration of every job on the PR run against run 41727046859 (#486), and the sum of the
  tests per part against the total (7817 in the copy on #486).
- Negative evidence in the PR: a temporary commit with a failing test in one half, with the red summary as a link.
- Withdrawal of the 2026-12-03 revision: AC-7 is proven again by the two-part tests in `test/rails/ci-in-parts.test.ts`
  and `test/rails/gate-slow-ci.test.ts`; `gate:slow` in CI shows the four parts green (`pnpm pr:verify`).

## Open questions

- **OV-1 ✅ decided** — `check:new-resource` also in three parts, at the cost of two extra copies (ADR 0076 point 3); otherwise
  it stays the longest job at 5,6 minutes.
