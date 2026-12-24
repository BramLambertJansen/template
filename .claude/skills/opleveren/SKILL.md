---
name: opleveren
description: Ship a reviewed branch (push, PR, CI loop until green) and clean up after the merge. Only the main session, only after the review.
allowed-tools: Bash(node scripts/kit/feiten.mjs *), Bash(pnpm pr:verify *), Bash(pnpm meting --trend), Bash(pnpm meting --pr-tabel --branch *), Bash(pnpm leespad), Bash(pnpm leespad *)
---

# Ship

Only after the reviewer (framework §8 step 5). See ADR 0046 points 25 and 26.

Before the push, check that the chosen route and its roles match framework §8; on ultra the skill `security-review` ran too. No self-review; all final checks stay.

Facts now:

!`node scripts/kit/feiten.mjs gates`

## Together in one response

Every response re-reads the whole context. These groups go in one response each; no step, check or stop below goes.

- After the reviewed commit: the push and `git fetch origin main`.
- After a successful push and fetch: the PR template (`.github/pull_request_template.md`), the lesson search, `pnpm pr:preflight <route>`, `pnpm meting --trend` and `pnpm leespad`.
- The title and body files, complete except what only exists after CI. The PR itself in the next response:
  `pnpm pr:create .pr-text/title.txt .pr-text/body.md` (that ignored directory), with `--draft` last when the task asks for a draft.
- After green, as the last work of the session: `pnpm meting --pr-tabel --branch <branch>`, the retro and any measurement the
  task asks for, each once. Then update the description once.

## CI loop until green

1. Push the feature branch with `git push origin HEAD` (no `-u`: the role gate refuses that form) and open the PR. Being behind
   `main`, also when the pre-push warns about it, is no reason to bring it in. A conflict, a red check or a refusal that names `main`, or a
   migration on `main` before `pr:snapshot` is. Never to `main`, never force-push; conflicts via `git merge --no-commit origin/main`
   and then `git commit -F <bestand>` (the bare merge cannot sign in the cloud). If
   `git diff --name-only HEAD...origin/main -- .claude/skills .claude/agents .claude/hooks .claude/settings.json .claude/settings.local.json` shows anything, then
   `node scripts/kit/bijhalen.mjs main`, update the named paths that the sandbox cannot write with Edit (owner approval), `git diff --quiet -- <paden>`
   and only then `git commit -F <bestand>`; no `add -u`/`-A`/`.`/`commit -a` before that (spec bijhalen, lesson #789; `docs/operations/recepten.md`).
   Before opening the PR (ADR 0101 point 6): search the open lessons the work touches (see step 8 of Cleanup); if
   the PR resolves one, the description gets `Closes #<nr>` and the section `## Lesson` with evidence, so that GitHub closes it at the
   merge. Only in the template itself: in an app `#<nr>` points to an issue of the app, so never a closing
   keyword there; an app PR does not resolve a template lesson, the outcome is `deels` or a comment (step 8).
   Before opening the PR: `git fetch origin main`, then `pnpm pr:preflight <route>` (who lands it, no gate) and put its output in the PR
   description. On full also `pnpm check:brief <body-file>`. On exit 1 fix the named cause. Never split one change to land part of it without the owner.
   The description has the line `Route: <lite|full|ultra>: <reason>` under `## What and why`: the route that was followed.
   On full with added or changed behavior the owner lands it, also when `pr:preflight` names the main session (ADR 0128).
   When `pr:create` is refused because the branch changes `scripts/`, `rails/` or a host file, follow the step the refusal names
   (card, "Open a PR when the branch changes …"): in the cloud the MCP tool, locally one terminal command for the owner.
   A GitHub form you needed that is not on the card: add it as a row in this PR when it fits the topic, otherwise file a lesson
   (kind `Friction in the workflow`, "missing recipe" in the title).
   When `guard files touched` in the review package is not `0`, the PR description opens with the lines `Protection:`, `Proof:` and `Undo:`
   of the PR template, before `## In plain words`; only attribution lines may stand above them. Write them in the body file before the
   review. Copy that signal line with all its rows under `## Signals`, and again from the new package after a later commit that touches a
   floor file. A row or test that a feature needs in a floor file goes along with that feature; a drop or a changed guard gets its own PR.
   Guideline: at most three such PRs a week (agreements, no check).
   Next, or first when those lines are not there, comes `## In plain words`: three to six sentences without jargon about what was done, why and
   what it delivers; the shipping message to the owner also starts with it; on lite the plan card comes before it (skill `intake`).
   A `### Plan card` that already stands there stays.
   The existing pre-push hook runs `pnpm gate:push` (`gate:fast` scoped to the branch's changes); CI runs the whole
   `gate:fast`. Start neither yourself before the push or for the handover, only to reproduce a red CI job (step 3).
   Targeted feedback is not a full green gate. Every PR keeps all CI checks; do not reuse an old result.
2. Wait with one `pnpm pr:verify <nr> --watch` in the foreground, with the longest time limit the tool allows; if that runs out, run it
   again. Its green result is the evidence for that head SHA; verify again only after a new commit or a rerun job. If the platform wakes the
   session on CI events, end the turn instead and run `pnpm pr:verify <nr>` at the wake: still pending, end the turn again; red, step 3. No other wait command: only this script checks the SHA, branch and origin of the check.
   Follow the PR in one way, never both: the watch, or a subscription to its events (then no `--watch`: `pnpm pr:verify <nr>` at each wake
   stays the evidence, one own check-in covers a CI that stays silent, and unsubscribe when the work on the PR is done).
   If pnpm does not start or the worktree refuses despite equal head SHAs, follow `docs/operations/agent-doorloop.md`,
   "When pr:verify does not start or the worktree refuses" (lesson #329); the same verification stays mandatory. In the cloud, when
   the worktree demonstrably cannot reach the PR head, `pnpm pr:verify <nr> --zonder-werkmap` counts as evidence; state that in the PR (spec cloud-werkmap-herstel).
   Only the output of `pr:verify` that the main session ran itself counts as evidence, not that of a subagent (ADR 0084 point 5).
3. On red: `pnpm pr:log <nr>` shows per red job the cause with its `file:line`, or the lines around each error when the causes are not complete (ADR 0102). If that does not work: the rows "Red jobs of a run" and "Log of a job" of the card
   `docs/operations/recepten.md`, locally and in the cloud. Then fix the cause, commit, push and wait again. No fixed number of rounds.
4. Every review gets the path of `node scripts/kit/reviewpakket.mjs --route "<route>: <reason>" [--sinds <reviewer-sha>]` (R-WORK-11), on full also the brief, and the three opening lines when the PR has them. The route is that of the `Route:` line: up when the work turns out heavier, never down. After fixes the reviewer looks only at the difference: `git diff <reviewer-sha>..HEAD` (package with `--sinds`), per blocking finding resolved or not (exceptions: `docs/operations/review-checklists.md`, "Way of working"). This also holds after bringing in `main` and after a commit with only a roadmap tick (step 1 and 7): first that review, with the same exceptions, then `pr:merge`. Small findings do not go into the loop: one list `## Kleine bevindingen` in the PR description. If something is still unresolved after the fixdiff, a fresh developer, one effort level higher (R-WORK-14), gets only the open findings, the spec with its ACs or the brief, and the branch, not the earlier conversation; their fix again gets a fixdiff review. If something is still open then, stop and put one bundled decision to the owner (ADR 0105).
5. Stop and ask the owner on: (a) a fix that would weaken a rule, check, hook or test; (b) the same error three times in a row (then first carry out the lesson step from Cleanup step 8);
   (c) a cause outside the code (runner, GitHub outage); (d) a gate path that must change (framework R-REPO-03).
6. The loop lives only within the session: no timer, token or credential work.
7. If the PR holds the implementation of a spec: `gebouwd` follows from the AC coverage (the tests name the AC ids), nobody
   writes a status line (ADR 0104). If the PR builds the spec completely and the spec names a roadmap item, set the
   roadmap tick with a test path or check name in a normal commit; that can happen before opening the PR and does not wait for
   green. There is no separate status PR (`docs/operations/agent-doorloop.md`, "Finishing the PR and statuses").
8. Run `pnpm meting --trend` and `pnpm leespad`. Put every "let op" line (the trend: a real step up in review rounds
   or CI red; `pnpm leespad`: growth against the base) in the PR description and name it in the shipping message
   to the owner; the owner decides (R-DOC-08, ADR 0070). Report "onbekend" as unknown. Also put the table of
   `pnpm meting --pr-tabel --branch <branch>` in the PR description (R-PRIN-07). Fill the `## Retro` heading of the PR
   description with the output of `node scripts/kit/retro.mjs --branch <branch>` (tokens per role and model, role-gate
   refusals, retries and CI rounds; spec `retro`), not from memory; run it at the end of the session, because the
   metrics and transcripts are local.

## Merging

If the task says the PR never lands (a draft that is closed afterwards, such as the baseline task in
`docs/operations/token-baseline.md`), stop after the CI loop: keep the draft, skip this section and "Cleanup" except its step 8 (lesson), and report the PR
number, head SHA, CI and review rounds and the output the task asks for.

A PR that touches an owner path (`node scripts/kit/feiten.mjs pad <pad>` shows `merge eigenaar`), changes the status line of a
spec, is on route ultra, or is full with added or changed behavior (also after a yes on the plan card, ADR 0128) is merged by the owner with the button on GitHub: open the PR under their account, notify them and wait. Other work
(ADR 0069, ADR 0093) is merged by the main session, only like this:

1. The PR touches no owner path and no status line of a spec, and the mandatory checks are green on the head (the script
   checks all three), and its route is not ultra and not full with added or changed behavior. The script does not see the
   second. It refuses ultra, an ultra minimum in the review package (also when the way down was used), a description without exactly one
   `Route: <lite|full|ultra>: <reason>` line outside a comment, and a line lower than the reviewed route.
2. A fresh reviewer approved exactly the head, again after every push (agreement; the script no longer checks this), also after
   bringing in `main` or a roadmap tick (CI loop step 4). If the reviewer approved "onder voorbehoud van runnerchecks", then
   the owner merges, not `pr:merge` (`docs/operations/agent-doorloop.md`, spec ci-bewijs).
3. Every bot thread is answered or outdated; an external review is no condition. Answer a processed bot finding in its thread,
   after the push with the fix, with `pnpm pr:reply <nr> <id> <body-file>` (`<id>`: the root id, read as on the card
   `docs/operations/recepten.md`), locally and in the cloud (ADR 0120). Nobody closes a thread. With a thread opened by a
   human, the owner merges.
4. `pnpm pr:merge <nr>` checks mode, paths, the `Route:` line and mandatory checks via GitHub and names what is missing. It always refuses a
   floor file, a deleted test file, a path under `.claude/`, `.github/` or `rails/hooks/` or a lefthook file, and a head
   without a review package of that head (`node scripts/kit/reviewpakket.mjs --route "<route>: <reason>"`): package the last fix first (spec agent-samenvoegen AC-14 to AC-16). It also refuses
   an open thread (step 3) and names the first root id. Never `gh pr merge`, `gh api …/merge` or another route. If the script reports "CI op main
   loopt nog", `main` is not red: wait until the run is done and try again.
5. Report PR and SHA to the owner and follow the CI on `main`; red: revert PR. After a revert, a red `main` or a
   merge on a path of R-WORK-05, no more `pr:merge` (ADR 0069 point 5).

## Fresh session

When the PR waits for the owner, or agreed work remains after Cleanup: load the skill `handoff`, which offers a fresh session once per piece.
A handover before Cleanup names Cleanup as open, with what it needs from this session: the signal moments and lessons of step 8.
Otherwise the closing sentence of Cleanup is the offer.

## Cleanup

Only after the PR has been merged, also when the owner merged it themselves.

In the cloud (`CLAUDE_CODE_REMOTE=true`) steps 3 to 5 do not apply: no `switch --detach` and no `branch -D`. A
cloud session works on the branch the platform assigned (`docs/ENVIRONMENT.md`) and moves it forward after the merge following the
recipe row "New work after a merge on the same branch". If the owner gave permission for a separate branch per topic, the
next branch starts as it does locally, from a freshly fetched main; leave the merged branch in place (the container is
temporary). Steps 1, 2, 6, 7 and 8 do apply, and the removal of the review packages in step 5.

1. Trigger: `merged_at` is filled in the row "State and head of a PR" of the card `docs/operations/recepten.md`, locally and in the
   cloud; its `ref` and `sha` are `<headRefName>` and `<headRefOid>` below. Otherwise clean up nothing.
2. Stop and report, force nothing, if: `git status --porcelain` is not empty; the local branch is not `headRefName`; or the local branch
   has commits that are not in `headRefOid` (unpushed work).
3. First `git fetch origin` and the check from `docs/operations/agent-doorloop.md`, "Branch switches in a sandbox",
   before the switch. If the step touches a file protected by the runtime (such as under
   `.claude/skills/`), do not try the switch: a separate clean worktree if that is allowed, otherwise the owner.
   Then `git switch --detach origin/main`, with the check against that target ref: a lagging local `main` can
   contain old protected files that the sandbox does not restore. Updating local `main` is no cleanup step; the
   owner does that outside the sandbox with `git switch main` and `git merge --ff-only origin/main`. No rebase: `main` is squash-merged.
   If the switch fails, stop; read HEAD, branch, worktree and index following that procedure before any repair or
   commit. Never `reset --hard`; report what has not been cleaned up yet.
4. Remove another worktree of that branch first: `git worktree remove <pad>` without `--force` (otherwise git refuses to delete the branch).
   The worktree you run in yourself is cleaned up by the runtime or the owner; if step 3 detached the branch there, step 5 simply works.
5. `git branch -D <headRefName>` (`-d` fails after a squash merge). Only that branch, never `main`. Also remove its review packages with `rm`: each
   `.reviewpakket/<slug>-<sha7>….md` whose first line names exactly this branch (`# Review package <branch> @ …`); an old package holds the next work on the same branch to its route.
6. Check whether the remote branch still exists: `git ls-remote --heads origin <headRefName>` (one line: it still exists).
   Locally: then `gh api -X DELETE "repos/{owner}/{repo}/git/refs/heads/<headRefName>"`, as a separate command
   (spec cloud-netwerkvorm; the role gate refuses `git push origin --delete`). Never `main`; the role gate refuses that too.
   Locally this step can raise a question for the owner. In the cloud (`CLAUDE_CODE_REMOTE=true`) no DELETE: the
   GitHub proxy refuses it with 403 and auto mode refuses it even earlier (spec cloud-netwerkvorm, F13, F14 and OV-13). There
   the repo setting `delete_branch_on_merge` cleans up the branch at the merge; if it still exists anyway, report that in the
   final report, and the owner deletes it on GitHub.
7. Final report: what was cleaned up (local branch, remote branch, worktree), which remote branch was left in place, and the SHA of HEAD after step 3 (in the cloud: after moving it forward).
   Fixed closing line, also when the answer is "nothing": "What must change in the spec template, the golden path or a check
   so that the next feature does not pay for this again?"
8. Lesson (ADR 0059): Walk through the signal moments of this session: closing question, third CI round, owner correction (pnpm meting),
   blocking review finding (`Leerpunt: ja`), second failed correction attempt. For each lesson learned: Lesson? Generic: file it following
   the issue template leerpunt (`pnpm issue:leerpunt create <title-file> <body-file>`) and report only the issue number (#<nr>), not the text. Only for this app:
   a path rule, spec or ADR (`docs/specs/`, `docs/adr/`) in the app, no issue. Nothing: say "no lesson".
   Before filing, first reconcile (ADR 0101 point 6): search the open lessons the work touches, with keywords from
   the touched paths and rules: the row "Search lessons" of the card `docs/operations/recepten.md`, not the whole list; the
   same form locally, in the cloud and in an app (it reads `template.repository`). The same search already belongs before
   opening the PR (CI loop step 1). Per touched lesson one outcome: `opgelost`
   (already handled in the PR with `Closes #<nr>` and `## Lesson`; GitHub closed it at the merge; without evidence only a
   comment; only in the template, in an app a workaround is `deels`), `deels` (comment `deels: <wat gedaan is>; open: <wat nog moet>` with the PR, if needed the body
   shortened to what remains) or `zelfde les opnieuw` (comment with the new reproduction, no new issue). Closing line per
   lesson: the outcome, or "no open lesson touched".
   Updating and closing (ADR 0101, 0109): the main session only, with `issue:leerpunt`, the same locally and in the cloud;
   the role gate refuses `gh issue` and the MCP issue tools (ADR 0120). Before every write the script does the target check (an
   open issue with label `leerpunt`, not a PR; issues and PRs share numbers), before a closing also the account check. Forms:
   `pnpm issue:leerpunt comment <nr> <body-file>`, `pnpm issue:leerpunt update <nr> <title-file> <body-file>` (title and body)
   and, for a duplicate, `pnpm issue:leerpunt close-duplicate <nr> <nr>` (it posts `duplicaat van #<nr>` first). Outcome
   `opgelost op main` (ADR 0109): if the fix is already on `main` without `Closes #<nr>`, then
   `pnpm issue:leerpunt close-resolved <nr> '#<nr>'`, which posts `opgelost: <reference>` and closes as completed. The
   reference (second argument) is one of: a merged PR as written there (in quotes), a 40-character commit SHA on main, or
   `docs/template/adr/<NNNN>-<slug>.md` of an accepted ADR. The reference must be valid; if it is invalid or not yet on
   main, do not close but `deels`.
   No other labels (R-ROLE-08): the script sets `leerpunt` at creation only. Closing as not planned, declaring outdated and
   reopening are done by the owner.
   Also ask (ADR 0081): did a step, check, hook or instruction in this session cost noticeable time, rounds or tokens without catching
   anything, or did you read code that could be much shorter or faster with equal behaviour? Then a lesson with place
   `Remove or simplify` and a `Rationale` with the lines `Metrics:`, `Takeover:` and `Fallback:`.
   The repo is `template.repository` from `.claude/gates.json`, in the template and in an app; the script reads it on `main`
   (spec template-repo). Put title and body in files under `.pr-text/<name>.md`.
   Title `Lesson: <kind>: <one sentence>`; body in the order of `.github/ISSUE_TEMPLATE/leerpunt.yml`, without app code, app data or secrets:

   ```text
   ### Kind
   <a kind from the template>
   ### Source
   <app PR number, check name or signal moment>
   ### Cost
   <counts from pnpm meting or the PR; unknown is unknown>
   ### Generic reproduction
   <steps on a fresh copy of the template>
   ### Proposed place
   <Remove or simplify, Type, Check, Golden path or generator, Skill, Path rule or AGENTS.md>
   ### Rationale
   <only with Remove or simplify: Metrics:, Takeover: and Fallback:, each on its own line; otherwise empty>
   ### Template SHA of the app
   <git merge-base HEAD template/main; in the template itself HEAD>
   ### Earlier
   <earlier: #nnn for a recurring error, otherwise empty>
   ```

   If the label does not exist yet, report that; the owner creates the label. Triage and pickup belong to the owner.
   When the role gate refuses `issue:leerpunt` because the branch changes `scripts/`, `rails/` or a host file, put the lesson
   text in the PR body under `## Lesson (to file)`. After landing, file each `## Lesson (to file)` section of the landed PR
   with `pnpm issue:leerpunt create <title-file> <body-file>`.
   If a PR closes a lesson (closing keyword or link), the description gets the section `## Lesson` with per issue
   `- #<nr>: step <Type|Check|Golden path or generator>; evidence <test path>`; that test fails on the old code: you have
   seen it, no CI job checks it, the reviewer reads it. For an integration or e2e test: `evidence no test: <reason>`, and then the owner merges.
   For a text step (`step Skill`, `Path rule` or `AGENTS.md`; ADR 0107; recipe `docs/operations/gedragsbaseline.md`):
   `- #<nr>: step <Skill|Path rule|AGENTS.md>; evidence baseline: without <a>/<n>, with <b>/<b> (<model>)` with a block
   `### Scenario #<nr>`, or `- #<nr>: step <Skill|Path rule|AGENTS.md>; evidence no baseline: <reason>`; the owner merges.
   For `step Remove or simplify`: `evidence metrics: <before> → <after> (<source>)` with numbers, the issue has that place,
   the existing tests stay green and the owner merges.
   Close the session with the fixed sentence "Workflow clean; start a new session for new work." (owner decision 26-11-2026, lesson #560)
