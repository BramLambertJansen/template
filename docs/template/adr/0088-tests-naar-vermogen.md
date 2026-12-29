# 0088 — Tests by capability: skip where the cage cannot start, never in CI

Status: accepted

Revised: 2026-11-17 (#778): Consequences, the effect tests are withdrawn with ADR 0091
Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision

Changes [0072](0072-destructief-alleen-in-de-kooi.md) point 2 (the last sentence: a test that needs the cage never skips
itself) and the consequence there that `gate:fast` is red on a machine without bubblewrap; revises the consequence in
[0085](0085-worktree-installatie-in-de-sandbox.md) about the roughly 382 unit tests that fail in the sandbox. Threshold: A3 (weakening a
check: tests skip locally) and A4. Worked out in: [spec](../specs/tests-naar-vermogen.md). Trigger: lesson #607
(with #637).

## Context

In the Bash sandbox of Claude Code `pnpm test:unit` is always red: 382 tests in 10 files. Almost all of them start a command
via the cage (`inKooi`), and bubblewrap may not create a namespace inside the sandbox (`No permissions to create a new namespace`);
a few start a child process without `TMPDIR`, which then writes to `/tmp` (`EROFS`), or put canaries in `/var/tmp` and the
home directory for a test that needs the cage anyway. The pre-push hook runs `pnpm gate:fast` and so refuses every push by an
agent; `--no-verify` is forbidden (R-REPO-05). The red catches nothing: in CI the same tests are green. A hook that is always red
teaches agents and the owner to ignore red.

## Decision

1. **Skip only on a probe of the capability.** There is one capability: `kooi` (can bubblewrap start a cage here). A
   test that needs the cage skips when the probe does not find that capability, with one message ("draait in CI"). No
   variable, environment name or option switches skipping directly; the probe measures the environment. A cage that starts but does not
   shield counts as present: those tests fail, everywhere. A test that only fails because it starts a child process without `TMPDIR`
   gets `TMPDIR` passed along instead of a condition.
2. **One place.** The probe runs once per test run in a global setup under `test/setup/`; tests read the result via
   one helper there. A test file names the condition visibly as a skip that the test counter of the role gate counts; the ban
   on skipping existing tests (R-ROLE-03) stays unchanged. Applying it in the existing files is done by the main session
   with this decision as owner approval (R-TEST-02); no assertion changes.
3. **In CI every skipped test is red.** After every vitest run in CI (`GITHUB_ACTIONS` or `CI` set) one skipped
   test makes the run red, by name; if the capability is missing in CI, the run already fails in the setup (failing closed). No manual
   list.
4. **Visible when green.** `gate:fast` also shows the warning lines (those starting with `⚠`) when the gate is green, so that an agent sees in the
   output of the pre-push hook that tests did not run.

## Alternatives

- **Environment name (`ben ik in de Claude-sandbox`)**: breaks with every new runtime and is a switch, not evidence.
- **A variable such as `SKIP_KOOI=1`**: any caller can then turn tests off, in CI too.
- **Skip hidden in a helper, invisible to the test counter**: that weakens R-ROLE-03.
- **A second capability for writable system directories**: unnecessary; the only tests that still needed it already need the
  cage.
- **Pre-push without `test:unit`**: also loses the tests that do work in the sandbox.

## Consequences

- Locally green is not evidence, only CI is. An agent can see green locally while role gate and cage tests did not run;
  it sees the `⚠ skipped` line, and `pnpm pr:verify` until green remains the evidence (R-WORK-12).
- Residual risk, accepted: locally a caller can make the probe fail (for example `PATH` without `bwrap`); then the
  cage tests skip. A machine without bubblewrap is therefore no longer red locally, but reports it. CI catches both.
- Whoever turns off an existing condition in substance escapes the counter (same number of skips) but not CI. Whoever chooses their own
  reporter locally does not see the message; CI uses the fixed invocation.
- A new cage test without a condition is red in the sandbox and so stands out; with a condition in an existing file it requires
  owner approval via the counter.
