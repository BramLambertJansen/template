---
status: approved
namespace: toolchain-bewaking
---

# Safeguards for the toolchain

## Goal

A weekly check reports through one issue when Node, pnpm or TypeScript lags behind the policy "highest within the
trusted major" (R-PROV-04, ADR 0111), or when the next major is ready.

**Trigger.** Plan "update and keep up the toolchain" (owner, 24-11-2026), PR 4. Renovate keeps up the patches, but
nobody noticed when a Renovate PR stayed red for weeks (#967). A major that was ready only stood out when someone looked.

**Owner decisions 25-11:**

- The check reports through one issue. The run stays green if the issue succeeded.
- Backlog counts from the first allowed successor of the pin.
- A red or too-long-open Renovate PR stays with the spec `dependency-achterstand`. The limits 14/7/60
  days apply there, and "CI red" is added (AC-9 there).
- The workflow also runs in apps.

Safeguards and `.github/**` are critical work (R-WORK-05). Spec, code and tests therefore go in one PR, and the owner merges.

## Roles and who sees what

| Role | Does | May not |
|---|---|---|
| workflow `toolchain` (weekly and manually, on `main`, in the template and in every app) | reads the npm registry and the Node releases; creates one issue, updates it or closes it | write anything other than that one issue and its comments |
| `pnpm check:toolchain` (locally, every role) | reads the same sources and prints the messages | write: without `--issue` only `GET` |
| owner | gets a notification on a new issue or a new comment; updates the pin, repairs the Renovate PR or starts a major through the major checklist | — |

## Data changes (with grants)

n/a — no table or migration; the check keeps its state in one GitHub issue.

## Routes and error codes

n/a — no API route, permission or error code; `pnpm check:toolchain` reports through output and exit code.

## Integration

n/a — no integration of the app; the workflow reads the npm registry and the Node releases and writes one issue with
the token of the workflow, as rail work (see Roles and who sees what).

## Copy the shape of

No resource from `docs/gouden-pad.md`. Rail work follows existing shapes:

- `scripts/kit/dependency-achterstand.mjs`: a pure assessment with `nu` as input, an API layer with an injectable
  `fetch`, exit codes 0/1/2 and only `node:` and relative imports.
- `scripts/kit/leerpunt-check.mjs`: writing an issue with the token of the workflow.
- `.github/workflows/dependency-achterstand.yml`: a weekly job with `concurrency`, checkout without credentials and mise
  for node.
- `test/rails/dependency-achterstand-workflow.test.ts`: workflow checks on text.

## Reuse and UX

No screen. Output in Dutch until the English conversion translates it; new lines are English (R-CODE-10). One line per
message. Below, `<tool>` is always `Node`, `pnpm` or
`TypeScript`.

**Messages**

- Backlog:
  `backlog: <tool> <gepind>, allowed <nieuwste>, behind since <JJJJ-MM-DD> (<n> days)`. "Behind since" is the
  release date of the first allowed successor plus 7 days; `<n>` is the number of days since then.
- Next major: `next major ready: <tool> <major> (<reden>)`. The reason per tool:
  - Node: `LTS <codenaam>`
  - pnpm: `latest is <versie>`
  - TypeScript: `typescript-eslint <versie> allows typescript <bereik>`

**Closing lines**

- Backlog: `Toolchain is behind: <n> message(s). Update the pin or find out why Renovate is stuck.`
- Only a next major:
  `Toolchain up to date, next major ready: <n> message(s). Start the major with the major checklist (R-PROV-04).`
- Green: `Toolchain ok: Node <versie>, pnpm <versie>, TypeScript <versie>.`
- After the issue (with `--issue`): the closing line from above, followed below by one of:
  - `Issue #<nr> created.`
  - `Issue #<nr> updated.`
  - `Issue #<nr> unchanged.`
  - `Issue #<nr> closed.`
  - `No issue needed.`

**Errors**

On an error one of these lines follows:

- `Source: <url>: HTTP <status>`
- `Source: <url>: <error message>`
- `Source: <url>: missing <field>`
- `<bestand>: <reden>`
- `unknown value: <value>`
- `GitHub-API: <pad>: HTTP <status>`
- `GitHub-API: <pad>: <foutmelding>`
- `<NAME> is missing` (only with `--issue`, for `GITHUB_TOKEN` or `GITHUB_REPOSITORY`)

**JSON**

`--json` gives `{ "achterstand": [{ "tool", "gepind", "toegestaan", "sinds", "dagen" }], "volgendeMajor": [{ "tool",
"major", "reden" }] }`. On an error it gives `{ "fout": "<regel>" }`.

**Issue**

- Title: `Toolchain: achterstand of volgende major`.
- Body: the messages as a list, with as its last line `Updated by the toolchain workflow on <JJJJ-MM-DD>.`
- Comment on changed messages: `The messages changed on <JJJJ-MM-DD>; see the description.`
- Closing comment: `No message any more on <JJJJ-MM-DD>: the toolchain follows the policy.`

## Acceptance criteria

### Sources

| Source | Fields | Error on |
|---|---|---|
| `https://nodejs.org/dist/index.json` | a list with `version` (`v<x.y.z>`; the `v` is dropped), `date` (`JJJJ-MM-DD`) and `lts` (`false` or a code name) | no list, an empty list, or an element without these fields |
| `https://registry.npmjs.org/pnpm`, `…/typescript`, `…/typescript-eslint` | `time` (version → ISO timestamp), `dist-tags.latest` and for typescript-eslint `versions.<v>.peerDependencies.typescript` | missing `time` or `dist-tags.latest`, a `time` without a stable version, or a missing peer for the version used |

### Pinned versions

| Tool | Where | Note |
|---|---|---|
| Node | `node = "…"` in `mise.toml` | — |
| pnpm | `packageManager` in `package.json` | — |
| typescript-eslint | `devDependencies` in `package.json` | — |
| TypeScript | `version:` under `importers:` › `.:` › `devDependencies:` › `typescript:` in `pnpm-lock.yaml` | `package.json` has a range for TypeScript (`~6.0.3`) and no pin. The lockfile keeps the resolved version. |

### Calculation rules

- **Stable:** a version of the form `x.y.z`, with digits only.
- **Day:** the UTC date, `JJJJ-MM-DD`. For npm the date part of the timestamp, for Node the field `date`. A difference in
  days is the whole number of days between two dates at 00:00 UTC.
- **Old enough:** the day of the release plus 7 ≤ the day of `nu`.
- **Successors:** the stable versions in the major of the pin that are newer than the pin and old enough. For TypeScript
  they must also fall within `peerDependencies.typescript` of the pinned typescript-eslint.
  - **First:** the lowest successor.
  - **Newest:** the highest successor.
- **Backlog:** there is a successor, and the day of `nu` minus (the release day of the first + 7) > 14.
- **Next major:**
  - Node: the highest major above that of the pin, with a release whose `lts` is not `false`. The code name is that of the
    highest such release.
  - pnpm: the major of `dist-tags.latest` is higher than that of the pin.
  - TypeScript: the peer of `dist-tags.latest` of typescript-eslint contains `<major+1>.0.0`, and typescript has a
    stable version in that major.
- **Ranges:**
  - Allowed are `||`, a space as "and", the operators `>=`, `>`, `<=`, `<` and `=` directly followed by a version,
    a bare version, and `^` and `~` with the semver meaning.
  - Every other form gives `unknown value: <bereik>`, also a space between the operator and the version.
- **Values in the output and the issue:**
  - Allowed are only stable versions, code names matching `^[A-Za-z]+$` and ranges in the form above.
  - Every other value is an error.

### Criteria

- **toolchain-bewaking/AC-1**
  - **Given:**
    - a pin on Node 26.11.1;
    - the releases 26.12.0 (14-10), 26.12.1 (21-10), 26.13.0 (28-10) and 26.13.1 (10-11);
    - `nu` = 2026-11-25.
  - **Then:** the check reports `backlog: Node 26.11.1, allowed 26.13.1, behind since 2026-10-21 (35 days)` and
    ends with exit code 1.
  - **Boundary case:** with a pin on 26.13.0 and `nu` = 2026-11-25 there is no message (8 days). With `nu` = 2026-12-02
    there is one (15 days).
  - Test: `test/scripts/check-toolchain.test.ts`
- **toolchain-bewaking/AC-2**
  - **Given:**
    - a pin on pnpm 12.21.0;
    - the releases 12.22.0 (01-11), 12.23.0 (08-11), 12.24.0 (15-11), 12.25.0 (17-11) and 13.0.0 (01-11);
    - `nu` = 2026-11-25.
  - **Then:** the check reports `backlog: pnpm 12.21.0, allowed 12.25.0, behind since 2026-11-08 (17 days)`. So the
    clock does not go back through newer releases, and 13.0.0 never counts as a successor.
  - Test: `test/scripts/check-toolchain.test.ts`
- **toolchain-bewaking/AC-3**
  - **Given:**
    - a TypeScript pin on 6.0.3;
    - the pinned typescript-eslint with peer `>=4.8.4 <6.1.0`;
    - typescript 6.0.5 (old enough) and 6.1.0.
  - **Then:** the newest successor is 6.0.5, not 6.1.0, because 6.1.0 falls outside the peer.
  - Test: `test/scripts/check-toolchain.test.ts`
- **toolchain-bewaking/AC-4**
  - **Given:**
    - a pin on Node 26;
    - the releases 27.2.0 (`lts: false`), 28.0.0 (`lts: false`) and 28.1.0 (`lts: "Neon"`).
  - **Then:** the check reports `next major ready: Node 28 (LTS Neon)`.
  - **No message:** if only 27.x and 28.0.0 exist, all without LTS.
  - Test: `test/scripts/check-toolchain.test.ts`
- **toolchain-bewaking/AC-5**
  - **Given:** pnpm `dist-tags.latest` 13.0.0 and a pin on 12.
  - **Then:** the check reports `next major ready: pnpm 13 (latest is 13.0.0)`.
  - **No message:** if `latest` is on 12.x.
  - Test: `test/scripts/check-toolchain.test.ts`
- **toolchain-bewaking/AC-6**
  - **Given:**
    - a TypeScript pin on 6;
    - the newest typescript-eslint, 8.80.0, with peer `>=4.8.4 <7.1.0`;
    - a stable typescript 7.0.2.
  - **Then:** the check reports
    `next major ready: TypeScript 7 (typescript-eslint 8.80.0 allows typescript >=4.8.4 <7.1.0)`.
  - **No message:** if the peer is `<6.1.0`, or if there is no stable 7.x.
  - Test: `test/scripts/check-toolchain.test.ts`
- **toolchain-bewaking/AC-7**
  - **Only messages about the next major:** the check ends with exit code 0 and the matching closing line.
  - **No message at all:** the check ends with exit code 0 and the green line.
  - Test: `test/scripts/check-toolchain.test.ts`
- **toolchain-bewaking/AC-8**
  - **Given** one of these cases:
    - an answer that is not 2xx;
    - a `fetch` that throws;
    - a source in which a field from the table is missing;
    - an empty Node list (`Source: https://nodejs.org/dist/index.json: empty list`);
    - an npm `time` without a stable version (`Source: <url>: no stable version in time`);
    - an unknown range or an invalid code name;
    - a missing or invalid pin in `mise.toml`, `package.json` or `pnpm-lock.yaml`.
  - **Then:** the check ends with exit code 2 and the error line, also with `--issue`. With `--issue` it then writes nothing.
  - It never turns green without read data.
  - With `--json` it gives `{ "fout": … }`.
  - Test: `test/scripts/check-toolchain.test.ts`
- **toolchain-bewaking/AC-9**
  - **Given:** `--issue` with `GITHUB_TOKEN` and `GITHUB_REPOSITORY`. The check reads the open issues of
    `github-actions[bot]` with the fixed title, with at most 10 pages of 100.
  - **Messages, no open issue:** the check creates one (`POST`).
  - **Messages, an open issue already:**
    - If the messages differ from the body, it sets the new body (`PATCH`) and then the comment about changed
      messages.
    - If the messages are equal, it writes nothing. A backlog line contains the number of days. As long as there is
      a backlog, the body therefore differs every week, and a comment deliberately follows every week as a reminder.
    - If there are several open issues, it uses the oldest (lowest number).
  - **No messages, an open issue:** the check sets the closing comment and closes the issue (`PATCH` with
    `state: closed`).
  - **No messages, no open issue:** the check writes nothing.
  - An issue with the same title by another author does not count.
  - **Exit codes with `--issue`:**
    - 0 if the issue succeeded, also on a backlog;
    - 2 if a `GET`, `POST` or `PATCH` is not 2xx;
    - without `GITHUB_TOKEN` or `GITHUB_REPOSITORY` `<NAME> is missing` follows.
  - Without `--issue` the check only does `GET` on the sources and does not touch the GitHub API.
  - Test: `test/scripts/check-toolchain.test.ts`
- **toolchain-bewaking/AC-10** — The workflow `.github/workflows/toolchain.yml`:
  - runs only on `schedule` with cron `41 6 * * 2` and on `workflow_dispatch`, not on a PR or push;
  - has `concurrency` with the group `toolchain` and `cancel-in-progress: false`;
  - has `permissions: read-all` at workflow level;
  - gives the job exactly `contents: read` and `issues: write` (a job block replaces that of the workflow);
  - does the checkout with `persist-credentials: false`;
  - sets `GITHUB_TOKEN` only in the step that runs the script;
  - runs `node scripts/kit/check-toolchain.mjs --issue`, without a condition on the repo.
  - Test: `test/rails/toolchain-workflow.test.ts`
- **toolchain-bewaking/AC-11** — Withdrawn by ADR 0133 (`template:status` is gone; the weekly workflow runs the check, and `docs/framework.md` names it). Was:
  - **Given:** the template, **when** `pnpm template:status` runs.
  - **Then:** the output contains the line `Toolchain: pnpm check:toolchain (weekly in the workflow toolchain)`, and the
    script fetches nothing itself.
  - Test: `test/scripts/template-status.test.ts` (withdrawn)

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| The pin is newer than every successor, for example updated manually before the 7 days | no successor, so no backlog | — |
| The pin is a pre-release or not `x.y.z` | `<bestand>: <reden>` | exit 2 |
| Node: the pin is in a major without LTS (Current) | successors without the LTS requirement. A possible next LTS major is reported; the pin itself is not. The review of the pin PR checks the policy | — |
| The newest typescript-eslint does not allow a higher major | no message about the next major | — |
| Only messages about the next major | the issue is created or updated; exit 0 | — |
| A manual run at the same time as the scheduled one | `concurrency` runs them one after the other; the second finds the issue of the first | — |

## Also affects

- **Spec `dependency-achterstand`.**
  - New AC-9: an update PR with a red check run on the head is reported, regardless of its age. The run then ends with
    exit code 1.
  - The sources, the role and the edge case "Update-PR met rode CI" go along.
  - The workflow stays read-only (`permissions: read-all`; `check-runs` falls under it).
- **`docs/framework.md` §3:** the line "Enforced by" names `pnpm check:toolchain` and the workflow `toolchain`
  (R-PROV-04).
- **`test/scripts/github-ruleset.test.ts`:** `NIET_VERPLICHT` gets the job `toolchain`, because it does not run on a PR
  (R-CI-01). The reason is in the PR (R-TEST-02).
- **`package.json`:** the script `check:toolchain`.
- **`.github/workflows/toolchain.yml`:** new, protected path.
- `scripts/kit/template-status.mjs` (withdrawn): the reference line (AC-11).

## Out of scope

- Carrying out an update itself; Renovate and the owner do that with the major checklist.
- The Docker images and the mise tools other than Node; they follow through Renovate and `dependency-achterstand`.
- A separate issue per tool.

## Test plan

- **Unit:**
  - the assessment is a pure function over the pins, fixed registry fixtures and `nu`;
  - the source layer and the issue layer get a fake `fetch` that records the calls;
  - there is no network.
- **Rails:** the workflow text, in the same way as `test/rails/dependency-achterstand-workflow.test.ts`.
- **Locally:** `pnpm check:toolchain` once against the real sources; the result goes into the PR.
- **After the merge:** the owner starts the workflow once with `workflow_dispatch` and sees the issue or `No issue needed.`

## Open questions

- **OV-1 ✅ decided** — Report through one issue. The run is green if the issue succeeded. Backlog counts from the first
  successor. Point 3 of the plan stays with `dependency-achterstand`, with the limits 14/7/60 days instead of 7; "CI
  red" is added there. The workflow also runs in apps. (owner, 2026-11-25)
- **OV-2** — What happens to the issue when there is no message anymore? Options: close it with a comment, or leave it open.
  Recommendation: close it with a comment (AC-9). An open issue then always means that there is something, and it stays findable.
- **OV-3** — The plan wants the check in `pnpm template:status`, but that script is deliberately offline (spec `template-release`).
  Options: a network call, or a reference line. Recommendation: a reference line (AC-11), so that `template:status` stays
  offline. The issue has the current state.
