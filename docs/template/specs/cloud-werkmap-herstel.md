---
status: approved
namespace: cloud-werkmap-herstel
---

# Cloud session: repairing node_modules and CI evidence without a worktree

## Goal

An agent in a cloud session repairs an outdated `node_modules` in the main checkout itself. It also fetches CI evidence on a
PR head when the worktree cannot be on that head. That way no round with the owner is needed, who has no terminal in the cloud.

## Trigger

- Lesson #944, reported three times (#942, #943 and a third session):
  - In a cloud session `node_modules` in the main checkout lags behind `pnpm-lock.yaml`. Every pnpm hook then fails with
    `ERR_PNPM_VERIFY_DEPS_BEFORE_RUN`.
  - `scripts/kit/worktree-install.mjs` refuses in the main checkout (ADR 0085 point 1).
  - A bare `pnpm install` fails in the sandbox on the store (`ERR_SQLITE_ERROR`). With `--store-dir` it fails on
    `ERR_PNPM_ABORTED_REMOVE_MODULES_DIR_NO_TTY`.
  - With the owner's approval it worked each time: the store under the scratchpad and `--config.confirm-modules-purge=false`
    (20 to 21 s).
- Lesson #789, comments of 24 November 2026:
  - After the merge of a PR, `git switch --no-track -c <naam> origin/main` is not possible in the cloud, because the branch name is fixed and
    already exists.
  - The owner can merge `main` into the PR with "Update branch" on GitHub. If that step touches `.claude/skills`, the worktree
    cannot move to the new head and `pnpm pr:verify` refuses ("PR, branch of werkmap wijkt af"). No evidence comes then.
  - The script that merges `main` without the worktree (#789, first proposal) is outside this spec (see Out of scope).
- Measured on 24 November 2026 in this cloud session:
  - After an owner merge with a merge commit (#963), `git fetch origin main` plus `git merge --ff-only origin/main` brought the
    fixed branch onto `main` twice without an error.
  - `git merge --no-commit origin/main` followed by `git commit -F <bestand>` gave a signed merge commit.
  - `git commit-tree -S` fails in the sandbox: the signing service is not reachable there.

## Roles and who sees what

Only the main session and the owner; there are no user roles. The role gate does not change.

## Data changes (with grants)

n/a — no table or migration; the change is in `scripts/kit/worktree-install.mjs` and `scripts/kit/pr-verify.mjs`.

## Routes and error codes

n/a — no API route or error code; the visible messages of the scripts are verbatim in Reuse and UX.

## Integration

n/a — no external service of the app; the CI evidence via `pnpm pr:verify` is workflow tooling (Reuse and UX).

## Copy the shape of

- `scripts/kit/worktree-install.mjs`: the pure core `worktreeInstallBesluit` and `worktreeInstallCommando`, with the facts apart.
- `scripts/kit/pr-verify.mjs`: `checkProgress` and the pure helpers, with a test of its own.
- `scripts/kit/recepten.mjs`: recognising the cloud by `CLAUDE_CODE_REMOTE === 'true'`.

## Reuse and UX

There is no UI. Signatures (final; only the scripts read `process.env`):

- `worktreeInstallBesluit({ worktree, nodeModules, gewijzigd, cloud })`, with `cloud: boolean` (if it is missing, `false` applies).
- `worktreeInstallFeiten(root, cloud = false)`. It checks the managed files in a worktree, and with `cloud` also in the
  main checkout.
- `worktreeInstallCommando(tmp, cloud = false)`.
- `argumentsFor(args, cloud)` (now exported) returns `{ number, watch, zonderWerkmap }`.
- `prHeadKlopt(pr, { branch, head })` returns `boolean`: the PR is open, `pr.branch === branch` and `pr.headSha === head`.

The scripts read `cloud` as `process.env['CLAUDE_CODE_REMOTE'] === 'true'`.

Texts verbatim:

- The existing message in the main checkout outside the cloud stays:
  `✗ worktree-install geweigerd: dit is de hoofdcheckout; die richt de eigenaar in met scripts/bootstrap.sh (docs/ENVIRONMENT.md)`.
- Usage message: `Gebruik: pnpm pr:verify <nummer> [--watch] [--zonder-werkmap]`.
- `--zonder-werkmap` outside the cloud: `--zonder-werkmap werkt alleen in een cloudsessie (CLAUDE_CODE_REMOTE=true)`.
- First output line with `--zonder-werkmap`: `PR #<nr> · <sha> (alleen CI-bewijs op de PR-head; werkmap niet getoetst)`.
- Deviating PR with `--zonder-werkmap`: `PR, branch of head wijkt af van de gecontroleerde commit; bewijs opnieuw ophalen`.

## Acceptance criteria

- **cloud-werkmap-herstel/AC-1**: Given the main checkout (no linked worktree) with `cloud: true`, `node_modules` as a
  directory or absent, and an empty `gewijzigd`. When `worktreeInstallBesluit` decides, the outcome is `installeren`. With
  `cloud: false` or without `cloud`, the same input gives the existing main-checkout refusal.
  Test: `test/scripts/cloud-werkmap-herstel.test.ts`
- **cloud-werkmap-herstel/AC-2**: Given the main checkout with `cloud: true`, when `node_modules` is a symlink or
  `gewijzigd` is not empty, `worktreeInstallBesluit` refuses with the same message as in a worktree.
  Test: `test/scripts/cloud-werkmap-herstel.test.ts`
- **cloud-werkmap-herstel/AC-3**: Given `cloud: true`, when `worktreeInstallCommando` builds the command,
  `--config.confirm-modules-purge=false` is the last argument. Without `cloud` the arguments are the same as now.
  Test: `test/scripts/cloud-werkmap-herstel.test.ts`
- **cloud-werkmap-herstel/AC-4**: Given a git fixture as the main checkout in which `package.json` differs from HEAD. When
  `worktreeInstallFeiten(root, true)` reads the facts, `gewijzigd` names `package.json`. `worktreeInstallFeiten(root)`
  gives an empty list there. Test: `test/scripts/cloud-werkmap-herstel.test.ts`
- **cloud-werkmap-herstel/AC-5**: Given the script as a subprocess in a main-checkout fixture with a fake pnpm. When
  `CLAUDE_CODE_REMOTE=true` is in the environment, the script calls pnpm with the flag from AC-3. Without that variable
  it refuses and does not call pnpm. Test: `test/scripts/cloud-werkmap-herstel.test.ts`
- **cloud-werkmap-herstel/AC-6**: Given `argumentsFor`. The number always comes first; after it `--watch` and
  `--zonder-werkmap` come at most once each, in any order. Another flag, a duplicate flag, a number after a flag or
  more than three arguments gives the usage message. `--zonder-werkmap` with `cloud: false` gives the cloud message.
  Test: `test/scripts/cloud-werkmap-herstel.test.ts`
- **cloud-werkmap-herstel/AC-7**: Given `prHeadKlopt`. The result is only `true` if the PR is open, the branch is equal
  and the head SHA is equal to the SHA recorded at the start. So a PR whose head changes between two reads
  gives `false`. Test: `test/scripts/cloud-werkmap-herstel.test.ts`
- **cloud-werkmap-herstel/AC-8**: Given `pr:verify` as a subprocess with a `gh` stub on `PATH`, in the shape of
  `test/scripts/pr-verify-diagnostics.test.ts`. (a) With `CLAUDE_CODE_REMOTE=true` and `--zonder-werkmap`: if the stub gives
  another head SHA on a later read of the PR, the script ends with the deviation message and exit 1, never with
  green. (b) With `--zonder-werkmap` and a dirty worktree the output starts with the header line "werkmap niet getoetst". (c)
  Without `CLAUDE_CODE_REMOTE`, `--zonder-werkmap` gives the cloud message and exit 1. (d) If the PR gives a head SHA without
  a valid shape, the script ends with `Geen vertrouwde verplichte checks of geldige commit` and exit 1.
  Test: `test/scripts/cloud-werkmap-herstel-cli.test.ts`
- **cloud-werkmap-herstel/AC-9**: Given a git fixture as the main checkout with a merge in progress (`MERGE_HEAD` exists), in which
  `package.json` and `pnpm-lock.yaml` in the worktree are equal to the version in `MERGE_HEAD` but differ from HEAD. When
  `worktreeInstallFeiten(root, true)` reads the facts, `gewijzigd` is empty. If a managed file differs from both HEAD
  and `MERGE_HEAD`, it is in `gewijzigd`. Without `cloud` and outside a merge nothing changes. Trigger: after
  bringing in `main` with a new lockfile, the merge commit failed on outdated dependencies, while the script
  refused as long as the merge was not committed (measured in this cloud session, 24 November 2026).
  Test: `test/scripts/cloud-werkmap-herstel.test.ts`

## Edge cases

| Situation | Behaviour |
|---|---|
| Cloud, existing `node_modules` from another store | install removes and fills the directory without a TTY prompt (AC-3) |
| Cloud, linked worktree | unchanged, plus the flag from AC-3 |
| `--zonder-werkmap`: the head SHA is fixed at the start | before and after every check round (also with `--watch`) `prHeadKlopt`; on `false` the deviation message |
| `--zonder-werkmap` with a head SHA without a valid shape | `verifyZonderWerkmap` checks the shape before the first check round: existing error `Geen vertrouwde verplichte checks of geldige commit` (AC-8) |
| Cloud, merge in progress: a managed file is missing in the worktree and in `MERGE_HEAD`, but is in HEAD | does not count as changed: the worktree is equal to the deletion from the merge (AC-9) |
| Merge in progress outside the cloud (also in a linked worktree) | `MERGE_HEAD` does not count; only HEAD, as before (AC-9) |
| `CLAUDE_CODE_REMOTE=true` set locally | the script behaves as in the cloud. This is a process boundary that no check enforces (R-ROLE-05, owner decision 24 November 2026); a role gate refusal of that assignment is a roadmap item |

## Also affects

- ADR 0085: a `Herzien:` line. In the cloud the agent also installs in the main checkout. Consequence (see the Consequences of ADR
  0085): the Stop hooks there run `pnpm exec` on a `node_modules` that the agent can write.
- `docs/ENVIRONMENT.md` (toolchain message). Only the doc changes, not `scripts/kit/toolchain.mjs`:
  `test/scripts/toolchain.test.ts` requires that the repair message in the main checkout does not name the worktree script.
- `docs/operations/agent-doorloop.md`: starting new work on the fixed cloud branch, and "When pr:verify does not start or the
  worktree refuses": when `--zonder-werkmap` counts as delivery evidence.
- `.claude/skills/opleveren/SKILL.md` step 2, the same rule as evidence. Protected path: Edit in the main session with the
  owner's approval.
- `docs/operations/recepten.md`, two rows:
  - the fixed cloud branch after a merge: first `git merge --ff-only origin/main`; if that does not work (squash merge), then the row
    for bringing in `main`;
  - `pnpm pr:verify <nr> --zonder-werkmap`.

  `pnpm ratchet` checks those rows against the role gate (`docs:recept-rolhek`).
- `docs/roadmap.md`: an open item for a role gate refusal of an assignment `CLAUDE_CODE_REMOTE=`.
- Existing tests:
  - `test/scripts/worktree-install.test.ts` adds `CLAUDE_CODE_REMOTE` to `EIGEN_ENV`, and
    `test/scripts/worktree-install-real-pnpm.test.ts` removes it from `basisEnv`. Reason: in a cloud session the variable
    otherwise leaks into the subprocess tests, which then test the cloud path instead of the local one (R-TEST-02).
  - `test/rails/claude-sandbox-werkstraat.test.ts`,
    `test/scripts/pr-verify-werkmap.test.ts`, `test/scripts/pr-verify-diagnostics.test.ts` and `test/hooks/pr-evidence.test.ts`
    stay green unchanged.
- Critical work: `pr:verify` is in the path table and is delivery evidence. The owner approves the PR.

## Out of scope

- A script that merges `main` into a PR branch without the worktree (#789, first proposal). That gets its own design and PR.
- The SessionStart hook and the role gate (`.claude/hooks`, `rails/hooks`).
- Locally the main checkout stays with the owner.

## Test plan

Unit tests on the pure functions, with `cloud` as an explicit input. A git fixture for AC-4 and a subprocess with a fake pnpm
for AC-5, in the same shape as `test/scripts/worktree-install.test.ts`. Then in this cloud session:

- once `node scripts/kit/worktree-install.mjs` in the main checkout;
- `pnpm pr:verify <nr> --zonder-werkmap` on the PR of this spec.

The output of both goes into the PR section Bewijs.

## Open questions

- **OV-1 ✅ decided**: `worktree-install` in the main checkout only in the cloud, not locally (owner, 24 November 2026).
  Locally the owner has a terminal and a store of their own.
- **OV-2 ✅ decided**: the merge script from #789 gets its own PR (owner, 24 November 2026).
- **OV-3 ✅ decided**: `--zonder-werkmap` only in the cloud (owner, 24 November 2026).
- **OV-4 ✅ decided**: the cloud detection via `CLAUDE_CODE_REMOTE` is a process boundary for now. A role gate refusal comes in a
  critical PR of its own (owner, 24 November 2026).
- **OV-5 ✅ decided**: the output of `--zonder-werkmap` counts as delivery evidence, under three conditions: the ordinary
  `pr:verify` refuses on the worktree, the main session runs it itself, and the PR states it (owner, 24 November 2026).
