# ST-09 — Generic protocol for the field trial

This protocol belongs to [ST-09](https://github.com/BramLambertJansen/template/blob/d042c0b70/docs/roadmap.md). It holds no chosen app, domain schema, seed data or filled-in
test results. The owner chooses a small real app; app name, description, scope, fixtures and results belong
only in the separate app repo. A working setup is the first checkpoint, not the evidence that ST-09 is done.

## Preparing

1. Start with [the start instruction](../../START-NIEUWE-APP.md) and the current [setup playbook](../nieuwe-app.md).
   Read the app instructions and the existing [workflow](../framework.md#8-workflow), [DoD](../dod.md),
   [agent loop](agent-doorloop.md), [ADR 0040](../template/adr/0040-template-app-en-grens-core-app.md) and
   [ADR 0046](../template/adr/0046-werkstraat-en-beslisroute.md). Check facts, code and open PRs; described is not proven.
2. Ask only for a missing app name and short description. The chosen app must be able to prove a small vertical flow with an
   owner-scoped resource and an admin action. Discuss concrete fields, permissions and behavior only at the
   feature spec in the app repo; this protocol is no approved app feature spec or provider decision.
3. Before the first setup step, start a progress and intervention log in the setup directory. Record the source SHA, environment, start time,
   metric definitions and missing prerequisites, without secrets. After the repo is created, put the lasting reporting in the app.
   Record with it the baseline count of lessons according to the next section; do not wait for the template update.
4. Check the template setting, GitHub permissions, private branch protection and the availability of the local stack.
   A protection that cannot be achieved is an explicit limitation the owner decides on, not a working guarantee.

## Baseline count of lessons

Before the setup, freeze in the intervention log the template repository, the reference moment (ISO time with time zone),
the existing lesson issues and their highest issue number N (0 if there are none). Fetch all pages for it,
including closed issues. Replace `<template-repo>` with the repository from the setup, in the form `owner/repo`:

```sh
gh api --paginate 'repos/<template-repo>/issues?state=all&labels=leerpunt&per_page=100' \
  --jq '.[] | select(.pull_request == null) | {number, created_at, html_url, user: .user.login, body}'
```

Keep the output with the reference moment as measurement evidence with the log. It is a frozen snapshot, not a second
register for handling issues. A failed or incomplete query proves no zero. Existing lessons can
come from building the learning loop or from another app; so the total does not have to be zero at the start of the trial.
The baseline count 0 applies to **new trial findings** after this boundary, not to all lessons ever filed.

Use the same N and the same reference moment in all checkpoints. If the snapshot is missing for a trial that has already started,
reconstruct the boundary only with dated setup and issue evidence and state that reconstruction. If that fails, record
the baseline count as unknown; a later count does not silently become the starting situation.

## Evidence matrix

Use these IDs in the app spec, test matrix and checkpoint reports. Fill them with actual scenarios and results in
the app repo, not with sample data in the template. The existing requirements for tests and independent roles still apply.

| ID | Evidence goal | Check |
| --- | --- | --- |
| ST09-01 | New repo, source history, protection and a verified setup | Setup log, template SHA, doctor, database and browser/login check |
| ST09-02 | A user goes through the chosen vertical flow | Real-stack e2e and API/integration tests according to the app spec |
| ST09-03 | The admin action works only with the required permissions and MFA | Allowed and forbidden browser and API actions |
| ST09-04 | Data of another user stays shielded | Horizontal authorization tests via the direct API and pgTAP per RLS policy |
| ST09-05 | Invalid input and missing or expired authentication change no data | Negative integration tests with relevant error codes |
| ST09-06 | App and template checks stay green | Exact SHA, required gates, build and actual CI output |
| ST09-07 | Mobile, desktop, keyboard and accessibility | Playwright/axe at 375 and 1280 px, manual focus and keyboard check, and limitations |
| ST09-08 | Friction is visible from the setup on | Ongoing log of owner tasks, errors, recovery and measured time; generic friction as an issue with label `leerpunt` |
| ST09-09 | A real template improvement has been brought back and taken over | The chain lesson issue → template PR with a merge commit; conflicts expected beforehand and the actual conflicts |
| ST09-10 | The update keeps app functionality, data conventions and settings | The same regression matrix before and after the update on two exact SHAs |
| ST09-11 | Evidence and follow-up stay findable | Checkpoint reports in the app repo, CI links and template findings as issues with label `leerpunt` |

Test at least two independent users and an administrator, including missing required MFA. Test horizontal and
vertical authorization via the direct API and RLS, not only hidden buttons. Use isolated fixtures in the app,
stable role and label selectors and the existing test stack. E2E and integration use the real API and database, no mocks
of your own backend. Add no reporters or other infrastructure without a demonstrable need and the required approval.

## Ongoing recording in the app repo

Create `docs/validation/st-09/` there with a reading guide, test matrix, results index, findings register and checkpoint reports.
A checkpoint report holds executor/verifier, run ID, goal, time and measured duration, full app and template SHA,
environment/tool versions, exact commands and CI links, results per criterion, manual observations, interventions,
open findings and a conclusion with limitations. Record no personal data, tokens, passwords, session cookies or
local environment values in Git or reports. Keep app test data exclusively where the app tests need it.

- Use a unique run ID and SHA per measurement; keep old checkpoint reports and write a new report on a repeat.
- Distinguish passed, failed, blocked and not run. A value that cannot be measured is unknown, not an estimated result.
- Record beforehand how you measure setup time, owner handovers, recovery attempts, unexpected core changes and new
  template findings. Use the same definitions before and after the update; invent no threshold without a baseline.
- Take test counts only from actual machine-readable output. An expected refusal is a passed negative
  scenario, not a red test. Never let reporting mask the exit status of a failing check.
- Reuse Vitest, pgTAP, Playwright and GitHub Actions. Keep available machine-readable results, traces and
  screenshots as CI artifacts; they are temporary. The lasting summary and links to the exact runs are in the app repo.
  Only with a proven shortfall a small adapter, with tests on missing, partial and failing output.
- Keep one results index that points to the separate runs, and one findings register with ID, severity,
  reproduction, first run and issue/PR. GitHub stays the source for current issue handling; copy no discussions.
- CI does not write to main. The agent processes evidence through an ordinary app PR. Secrets and sensitive test data do not belong in logs.

## Execution

### 1. Setup and handover

Follow the playbook for the app the owner chose. Note manual work and errors during execution, not afterwards.
Check the source tree and history, actual protection, stack, migrations and browser/login. State missing
runtime boundaries; an agent with the same permissions is no enforced independent reviewer. The setup ends with a
handover and a question for the next task, not with silent feature work.

### 2. Vertical flow

After a follow-up task you record the first user flow and admin action in the required app spec according to ADR 0046.
Use the existing generator and UI components where they fit; build no second auth mechanism. Scope growth,
providers and dependencies need their existing decisions. A missing core component goes back to the template;
do not change `src/core` in the app. Collect evidence and findings per app PR; do not secretly finish other open work.

### 3. Frozen baseline

Choose a green, reviewable app commit and record all criteria, the source SHA and open risks. Note before the update which
actually app-specific changed files will probably conflict (ADR 0040). Do not continue without a
reproducible baseline. A green label without a check of the right SHA does not count.

### 4. Real template update

Choose a reusable shortcoming that was actually found. Bring the generic improvement back with regression evidence through a
separate template PR, with the required approvals, review and checks. No app code, app data or cosmetic
dummy change to tick off an update. After the merge by the owner you take the change over in an app branch through the
next release tag of the template (`git merge --no-edit template-v<x.y.z>`, ADR 0094), not through `template/main`;
follow "Een template-update binnenhalen" in [An app made from the template](template-app.md). An app on `0.1.0` does not have `pnpm template:status` yet and
reads the notes with `git show template-v<x.y.z>:docs/template-changelog.md` (step 2 there). Keep the merge parent, never
squash. The owner merges the app PR as a merge commit.

An app from the starter takes it over in another way, not by a merge, and lands it as a squash. The section "Updating the kit" of
`docs/landing-boundary.md` in the app says how:

```text
pnpm kit:update <tag> --apply
```

Record expected and actual conflicts, recovery steps and the new SHA. Run the same baseline checks and targeted
regression tests and check that app code, data conventions, settings and user and admin flows are kept.
Unexpected conflicts or regressions stay findings until recovery and retesting are proven.

### 5. Final report

Keep the report in the app: could the agent start the app and build an owner-scoped flow, which owner steps were
needed, did authorization and RLS work, did the app keep working after the update and which generic improvement gave demonstrable
gain? Link template problems to a template issue or PR with reproduction and evidence. App errors stay in the app.
Also keep improvements deliberately not carried out, with the reason.

At most a brief, non-app-specific evidence reference to the app commit, relevant runs and the
improvement PR goes into the template, without app data or a second results register. Tick off ST-09 only with the required evidence and owner approval.
Only a working demo, setup or mock test is not enough. If a prerequisite is missing, record blocked with the reason;
lower no gate and claim no green for checks that did not run.

Template findings go to the template repo only as an issue with label `leerpunt` ([ADR 0059](../template/adr/0059-leerlus-van-app-naar-template.md),
skill `deliver`, lesson step); no second register in the app. The final report counts with
the command from "Baseline count of lessons" on the template repo, with all its pages: a single page proves no complete
total.
Also keep the end reference moment and the output. Select issues with a number greater than N, created after the start reference moment
and with source evidence from this trial; findings from other apps at the same time do not count.

Within that selection, report the total, the number of lessons picked up (closed with closing evidence or as outdated,
[ADR 0078](../template/adr/0078-leerlus-met-bewijs.md) point 6; a label `leerpunt-zonder-bewijs` does not count as picked up) and the number of repeats (with `eerder:`). Compare these three counts with the baseline count 0 new
trial findings. A closed issue keeps counting; a repeat may point to an issue from before the boundary,
but only the new issue counts as a repeat. State N, the start and end reference moments and the selected issue numbers,
so that the selection can be checked. The total number of lessons in the repository may be given separately as context and is
no outcome of this trial.
