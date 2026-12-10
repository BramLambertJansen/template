---
status: approved # #690
namespace: tests-naar-vermogen
model: sonnet
---

# Tests by capability: skip where the cage cannot start, never in CI

## Goal

Tests that need the cage skip where a probe shows that the cage cannot start here (the sandbox of Claude
Code), with one message; in CI every skipped test is red ([ADR 0088](../adr/0088-tests-naar-vermogen.md), lesson #607).

Critical work (ADR, A3/A4): this decision PR holds only `docs/adr/` and `docs/specs/`; the build is a second PR.

## Roles and who sees what

n/a — test infrastructure for the main session, subagents, owner and CI; no app users. The main session changes the
existing test files: the role gate refuses tester and developer an extra skip and can ask the main session for approval
per test file; this merge is that owner approval (R-TEST-02). `verifyTestwijzigingen` in `scripts/kit/check-document-status.mjs`
runs only in the feature lane with an open decision and so does not block the build PR.

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no routes.

## Integration

n/a — no external service.

## Copy the shape of

- `test/setup/tmp-root.ts` — global setup that runs once per run and cleans up afterwards
- `scripts/kit/kooi.mjs` — `proef()` and `beoordeelProef()`: the probe of the cage and the messages
- `scripts/kit/gate-fast.mjs` — buffered output per gate and the closing line
- `test/scripts/kooi.test.ts` — tests that call the cage

## Reuse and UX

n/a — no UI. Literal texts (`<…>` is filled in):

- locally, at the end of the run: `⚠ overgeslagen: <n> tests, want de kooi kan hier niet starten (<reden>); ze draaien in CI, waar overslaan rood is (ADR 0088)`
- locally, when tests skip while the cage does work: `⚠ overgeslagen: <n> tests; ze draaien in CI, waar overslaan rood is (ADR 0088)`
- in CI, per skipped test: `✗ overgeslagen in CI: <bestand> > <testnaam>; in CI slaat geen test over (ADR 0088)`
- in CI on a missing cage, in the setup: `✗ kooi ontbreekt in CI (<reden>); in CI slaat geen test over (ADR 0088)`
- skip note per test: `kooi ontbreekt hier; draait in CI`

`<reden>` is the message from the probe of `scripts/kit/kooi.mjs` (`✗ kooi: bubblewrap does not start …` or `MELDING_GEEN_BWRAP`).

## Acceptance criteria

- **tests-naar-vermogen/AC-1** — `scripts/kit/kooi.mjs` gives, next to the message, a structured result of the probe with
  an exported kind: `goed`, `start-niet` (bubblewrap is missing or does not start) or `schermt-niet-af` (`MELDING_PROEF`).
  One module `test/setup/vermogen.ts` knows one capability, `kooi`: absent only on `start-niet`; on `schermt-niet-af` it is
  present and the tests fail. No variable, environment name or option switches skipping directly; the probe measures the environment.
  The probe runs once per vitest run as the global setup of the projects `unit` and `web` (not `int`), after
  `test/setup/tmp-root.ts`, and passes the result on through `provide`/`inject`. Test: `test/scripts/kooi-soort.test.ts`
- **tests-naar-vermogen/AC-2** — Fail closed in the setup: if the probe itself throws an exception, the run fails with that error
  (no skipping). The helper `vermogen('kooi')` gives `{ ontbreekt, melding }`; if `inject` yields nothing (a project without
  this global setup), `vermogen()` throws an error with the project name, never `ontbreekt: true`.
  Test: `test/setup/vermogen.test.ts`
- **tests-naar-vermogen/AC-3** — A test file sets the condition in one of three forms, with values only from
  `vermogen('kooi')`: (a) one visible `ctx.skip(vermogen('kooi').ontbreekt, vermogen('kooi').melding)` in a `beforeEach` of
  the smallest existing `describe` block or in the test itself; (b) for a top-level `test.each`, whose callback gets no
  test context: `test.skipIf(vermogen('kooi').ontbreekt).each(…)`; (c) if the cage starts through an own helper function of the
  test file and the blocks mix cage tests and ordinary tests: one visible line
  `TestRunner.getCurrentTest()?.context.skip(vermogen('kooi').ontbreekt, vermogen('kooi').melding);` in that local helper function.
  The condition is always in the test file itself and the counter in `rails/hooks/lib/testteller.mjs` sees it as a skip
  (`.skip(` with a call on any receiver, and `skipIf`); a skip in a shared helper under `test/setup/` is forbidden
  (ADR 0088, Alternatives). The reporter (AC-6) counts the skipped tests of all three forms.
  Test: `test/rails/kooi-voorwaarde.test.ts`
- **tests-naar-vermogen/AC-4** — The condition `kooi` goes into ten files (five of them withdrawn): `test/hooks/rolhek-padcorpus.test.ts` (withdrawn),
  `test/hooks/rolhek-effect.test.ts` (withdrawn), `test/hooks/rolhek-effect-hoofdsessie.test.ts` (withdrawn),
  `test/hooks/rolhek-specarchief-effect.test.ts` (withdrawn),
  `test/hooks/rolhek-gh-allowlist.test.ts`, `test/docs/start-nieuwe-app.test.ts`, `test/rails/ci-scan.test.ts`,
  `test/rails/document-status-lokaal-config.test.ts` (withdrawn), `test/scripts/runner-trusted-base.test.ts` and
  `test/scripts/kooi.test.ts` (also the canary tests of kooi/AC-4); the five withdrawn files were removed with the
  effect check and the document guard (ADR 0091, ADR 0089). In
  `test/scripts/cloud-setup.test.ts` and in the kooi/AC-3 test "zonder bubblewrap" the child process gets `TMPDIR: tmpdir()`,
  without a condition. No assertion, test name or number of test cases changes. The PR names per file the number of skipped
  tests in the sandbox next to the number that fails now; more skipped than failing has a reason per file.
  Test: `test/rails/kooi-voorwaarde.test.ts`
- **tests-naar-vermogen/AC-5** — In the sandbox of Claude Code (without `GITHUB_ACTIONS` and `CI`) `pnpm test:unit` ends with
  exit code 0, `cloud-setup.test.ts` and the test "zonder bubblewrap" pass, and the run prints exactly one line `⚠ overgeslagen: …`.
  Test: `test/rails/vermogen-reporter.test.ts`
- **tests-naar-vermogen/AC-6** — CI is `GITHUB_ACTIONS` or `CI` with a non-empty value other than `false` or `0`. A reporter in
  `test/setup/` (in `vitest.config.ts` next to the default reporter) counts after every run the skipped and `todo` tests, only
  in the projects `unit` and `web` (just like the global setup in AC-1; `int` does not count); in CI with at least one such test
  the exit code of vitest is not 0 and every test is in the output with the CI message. Fallback if a reporter cannot set the
  exit code: the reporter prints the CI message and `scripts/kit/gate-fast.mjs` makes `test:unit` red as soon as the output
  holds a line `✗ overgeslagen in CI:`. The build confirms that every CI call of `test:unit` goes through `gate-fast.mjs`, also the one
  of `pnpm check:new-resource --deel`; if a call does not go through it, the fallback covers that path too. Outside CI the
  reporter prints one `⚠ overgeslagen` line when there is at least one such test: with the reason from the setup if `kooi` is missing,
  without the part "want de kooi kan hier niet starten (…)" if `kooi` is present. Test: `test/setup/vermogen.test.ts`
- **tests-naar-vermogen/AC-7** — In CI with a missing cage the global setup fails with the CI message and no test runs. Test: `test/setup/vermogen.test.ts`
- **tests-naar-vermogen/AC-8** — Changed by spec schaduwmodus (AC-21): under every green gate, `gate:fast` shows the output
  lines that start with `⚠` and a space, or with `schaduw: `, before the list; a green gate without such lines shows nothing
  extra. Was: only the lines that start with `⚠` and a space. Test: `test/rails/gate-fast-waarschuwing.test.ts`
- **tests-naar-vermogen/AC-9** — Withdrawn by ADR 0100 (process evidence is not an acceptance criterion). Was: On the head of the build PR the CI jobs `gate:fast (test-1)`, `gate:fast (test-2)`,
  `check:new-resource (test-1)` and `check:new-resource (test-2)` are green with AC-6 active and 0 skipped tests; that also proves
  that `describe.skipIf(!bashAanwezig)` in `test/hooks/shell-glob-klasse-bash.test.ts` and the four `test.skipIf(IS_ROOT)` in
  `test/hooks/laden-commondir.test.ts` do not skip in CI. If that does not work, the build stops and asks the owner.
- **tests-naar-vermogen/AC-10** — Withdrawn by ADR 0100 (process evidence is not an acceptance criterion). Was: Docs in the build PR: `docs/operations/testuitvoering.md` (the condition, the message, red in CI),
  `docs/operations/agent-doorloop.md` (locally green with `⚠ overgeslagen` is no evidence; CI through `pnpm pr:verify`),
  `docs/operations/sandbox-bewijs.md` (no nested cage in the sandbox) and `CHANGELOG.md`. The edge case row in
  `docs/template/specs/kooi.md` has been there since the decision PR with the forms of AC-3; the build PR does not touch `kooi.md`.

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Sandbox of Claude Code: bubblewrap may not create a namespace | `kooi` is missing; tests skip with a message (AC-5) | n/a |
| Cage starts, yet writes outside the worktree (`schermt-niet-af`) | `kooi` present; tests fail, also locally (AC-1) | n/a |
| Locally without bubblewrap, or `PATH` without `bwrap` | `kooi` is missing; the message names the installation; accepted residual risk (ADR 0088) | n/a |
| The probe itself throws an exception | run fails, nothing skips (AC-2) | n/a |
| Project without the global setup (`int`) calls `vermogen()` | error with the project name, no skipping (AC-2) | n/a |
| CI without a working cage | setup fails (AC-7); the workflow step `kooi.mjs --proef` already fails earlier | n/a |
| Existing condition switched off in substance (`ctx.skip(true, …)`) | counter sees no increase; CI red (AC-6) | n/a |
| Local own `--reporter` | no `⚠` line; CI uses the fixed call | n/a |
| Agent sets `CI` or `GITHUB_ACTIONS` locally | stricter: cage tests red | n/a |
| New cage test without a condition | red in the sandbox: stands out | n/a |
| kooi/AC-4 test "de timeout stopt het commando" | now passes in the sandbox for the wrong reason (`inKooi` already throws at the probe); gets the condition | n/a |
| Top-level `test.each`: the callback gets no test context | `test.skipIf(vermogen('kooi').ontbreekt).each(…)` (AC-3, form b) | n/a |
| Cage starts through a local helper function in a block with cage tests and ordinary tests | one line `TestRunner.getCurrentTest()?.context.skip(…)` in that helper function, in the test file itself (AC-3, form c) | n/a |
| Locally tests skip while `kooi` is present | one `⚠ overgeslagen` line without the part "want de kooi kan hier niet starten (…)"; exit 0 (AC-6) | n/a |

## Also affects

`scripts/kit/kooi.mjs` (structured result, AC-1; voorReview), `vitest.config.ts` (global setup per project and reporter;
voorReview), `test/setup/vermogen.ts` and the reporter (gate: main session), `scripts/kit/gate-fast.mjs` and its test
(voorReview), the ten test files with the condition (AC-4) and `test/scripts/cloud-setup.test.ts` (gate: main session, reason
in the PR), a fixture under `test/rails/fixtures/`. Unchanged:
`lefthook.yml`, `.github/workflows/ci.yml`, `rails/hooks/**`. `check:migrations`, `check:secdef`, `test:db`/policies,
`test/security/resources.ts` and permission tests: n/a (no database, route or permission).

## Out of scope

Lesson #658 (runner message), the pre-commit job `secrets`/mise trust, fetching CI logs in the sandbox (#626), the Stop hook that
distinguishes "pnpm does not start" from "check red" (remaining point #621), extending the test counter.

## Test plan

`test/setup/vermogen.test.ts`: AC-1, AC-2 and AC-7 with an injected probe (`goed`, `start-niet`, `schermt-niet-af`, the
probe throws) and a missing `inject`. `test/scripts/kooi.test.ts`: the kind of the result per branch. A rail test for AC-6
that runs vitest on a fixture with one skip: with `CI=true` exit not 0 and the CI message, without it exit 0 and the `⚠` line
(R-PRIN-04); with the fallback the same check on `gate:fast`. The existing table test of `gate-fast` for AC-8. AC-5 and AC-9
as a result in the PR (sandbox locally, CI through `pnpm pr:verify`).

## Open questions

- **OV-1 ✅ decided** — `cloud-setup.test.ts` and the test "zonder bubblewrap" get `TMPDIR` instead of a condition
  (AC-4); with that the capability for writable system directories is dropped.
- **OV-2 ✅ decided** — A missing `bwrap` counts locally as a missing cage, with the installation message (AC-1, AC-5).
- **OV-3 ✅ decided** — In CI every skipped test makes the run red, not only a test with the cage note (AC-6).
