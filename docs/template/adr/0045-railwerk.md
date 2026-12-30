# 0045 — Rails work: role gate, hooks from main, ratchet, diff guard and maintenance mode

Status: accepted

Revised: 2026-10-30 (#385): the label `gate-wijziging` and the task mandate are withdrawn ([0063](0063-compacte-kennisbasis-en-lichtere-werkstraat.md));
removed in points 5, 7, 10, 15, 17 and 18.
Revised: 2026-11-03 (#472): point 3, the role gate also fails closed on timeout and crash (`onFailure: "block"`), Consequences;
tightens the safeguards; details in [spec](../specs/rolhek-dicht-bij-storing.md).
Revised: 2026-11-04 (#535): changed by [0079](0079-een-padtabel.md) points 1, 7 and 9, the lists in `.claude/gates.json`
become the path table `paden`, the fallback for a missing `voorReview` only still applies to the old form, and `ask` follows
the derived `altijdVragen`
Revised: 2026-11-12 (#692): by ADR 0089 points 1 and 2, in the template partly: point 10, maintenance mode does relax the status rules (A4, archive, decision PR); stays: the other rules of point 10; point 21 lapses in the template: an accepted ADR is rewritten in place; stays in an app
Revised: 2026-11-12 (#696): by ADR 0089 points 2, 5 and 8, the previous line lapses: no light regime; as soon as the GitHub App is proven, the diff guard and `check-document-status` disappear, and with that points 16, 17, 18, 19, 20 and 24 lapse; point 21, a correction to an ADR is a convention that the owner decides with their approval; point 22, the strict status rule lapses as a guard check; point 10 no longer names those two checks
Revised: 2026-11-14 (#714): shortened to what still applies after ADR 0089 and 0091; an overtaken point is one line with the place where it is now, the point numbers are unchanged, the old text is in git
Revised: 2026-11-15 (#728): point 22 no longer refers to `statusregelOvertreding`, that function is gone; the convention stays
Revised: 2026-11-18 (#796): changed by [0093](0093-agent-onder-eigenaaraccount.md) point 1, point 19 lapses: there is no GitHub App; the agent works under the owner's account
Revised: 2026-11-25 (#996): point 3, the workflow in `post-edit`, `stop` and `subagent-stop` also turns a crash (exit 1, for example a load error) into a 2; before, Claude Code then let that gate through (owner decision, lesson #995)
Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision
Revised: 2026-12-24: point 6, the optional docs role goes (owner decision, ticket 86): no start in 129 pull requests with a count per role
Revised: 2026-12-27: point 3 refers to spec rolhek-dicht AC-3 for the minimum Claude Code version; no change in decision

Supersedes 0011, 0017, 0031,
0032, 0033 and
0034. Threshold: A4. Consolidation without a change in substance (owner decision
2026-10-21, 0038 Consequences).

## Context

Rails work fails for agents in predictable places: an untested hook lets a detour through, an agent approves its own
work via `gh`, a list in three places drifts apart, a rule added after the code is never put into effect, an agent builds on outdated
prose. On top of that, until the GitHub App exists the agent is itself the owner: it pushes with the account that is also the only approver,
and GitHub does not let an author approve their own PR. In the template the agent also builds the rails itself, and nearly all
of that work falls under `voorReview` (0029 point 8, kept by 0038 point 8). A hook that the agent
changes on its branch takes effect at once in the running session; that boundary must stay, but not via a prompt per file.

The extension to seven roles (0023) was not built and lapsed with 0029. How a decision
comes about (merge is acceptance, threshold, task mandate, CI loop, merge and force-push ban for the main session) is in
0025, 0027, 0030 and 0038, not here.

## Decision

**Role gate and hooks**

1. **One role gate** (was 0011 point 1). `.claude/gates.json` is the only source for protected paths, test paths, `jsonGates`
   (`package.json` → `scripts`), approvers and write access per role (the path table, 0079). `check-docs` compares `CODEOWNERS` and `ask` with it (0089 point 3).
2. **Hooks are gates** (was 0011 points 2 and 11). Every hook has a table test with real stdin payloads and the expected exit code,
   including known bypasses. A rail fix starts with a test that fails on the old code.
3. **Hooks run from `main`** (was 0033 point 1; correction of the place from 0011). The source code is in `rails/hooks/`;
   `.claude/hooks/` holds only stubs that unpack and start the version of `main`. The reference point is the SHA of `main` on the
   remote, not the local `origin/main`. The loader itself checks the hashes of commit, trees and files; a forged object
   gives a closed hook, not other code. The role gate uses no network. Role gate and workflow fail closed (exit 2) if the
   reference point or the hook on `main` is missing. The role gate, and the workflow in `post-edit`, `stop` and `subagent-stop`, turn any
   exit code other than 0 or 2 into a 2 (revised 2026-11-25). The role gate also
   fails closed if the stub does not start, crashes, hits its timeout or gives invalid output: `onFailure: "block"` on the
   hook object of its PreToolUse entry (that field exists from Claude Code 2.1.295 on; the minimum version is in
   spec AC-3). The workflow hook fails closed on an error in the loader, via its own catch-all and on a crash of the
   script in those three events; `session-start` lets an error through on purpose. It fails open
   on a timeout or kill: Claude Code does not support `onFailure` on Stop and SubagentStop. The metrics hook, notification and status line always fail open. *Why (revised 2026-11-03):* a backstop that is open at
   every failure catches nothing exactly then; the hard boundary stays CI, the ruleset and the owner merge (R-PRIN-02,
   R-ROLE-10). A hook change takes effect only after the merge, in the next
   session; tests import the branch version. `rails/**` is a gate path and `voorReview`.
4. **Green before done** (was 0011 point 3). SubagentStop for the developer blocks until `gate:fast` is green, also with a
   clean worktree.
5. **No self-review** (was 0011 point 4). Blocked locally and without effect in CI: reviews,
   statuses and check runs via `gh`.
6. **Roles** (was 0011 point 8, changed in #94). Architect (spec and ADR), developer, tester and reviewer. Docs go
   along in the PR of the code; a fixed docs step after the merge does not exist. A larger cleanup is work of the main session.
7. **Developer follows the main session** (was 0032). On gate paths outside `voorReview` the developer subagent also gets no deny
   and no prompt, but does get the notice that the path needs owner review in the PR. Unchanged: an unknown subagent gets the
   strictest role (deny on every gate path); the write access of the other roles; migrations, generated files and existing
   tests; `jsonGates`; deny on `voorReview`. If `voorReview` is missing, every gate counts as `voorReview`.

**Maintenance mode and settings**

8. **Mode `onderhoud`, bound to the template repo** (was 0033 point 2). Key `onderhoud.repository` in `.claude/gates.json`,
   read from `main`, never from the worktree. The mode is on only if `origin` is that repository (case-insensitive);
   an app from the template has a different origin and so no mode. Unreadable means off.
9. **In `onderhoud`** (was 0033 points 3–4) `voorReview` is a notice for the main session and developer, like the other
   gate paths, except the list `altijdVragen` (`.github/**`, the hook stubs, `settings.json`, `gates.json`, `decisions.json`,
   `package.json` and the lockfile): there ask stays for the main session and deny for a subagent. The Edit rules in `ask` of
   `.claude/settings.json` equal `altijdVragen`; outside the mode the role gate asks itself and fails closed.
10. **Unchanged, also in `onderhoud`** (was 0033 point 5): deny rules and forbidden git and `gh` actions (push to `main`,
    force push, `--no-verify`, merging, reviews, check statuses, `docker`), existing tests,
    committed migrations, generated files, `.env*`, `jsonGates`, the write access of the other roles and the merge by
    the owner.
11. **Shared Claude Code permissions** (was 0034, changes 0033 point 6). `acceptEdits` as the default mode and `allow` for fast
    checks, pushing to a feature branch, creating PRs and read-only `gh` work are in the shared `.claude/settings.json`, not
    only locally. An `allow` does not lift a `deny` or `ask`; the sandbox and the hooks from `main` keep applying.

**Ratchet and facts**

12. **Ratchet** (was 0011 point 5). `.kit/baseline.json` plus ESLint bulk suppressions: a new violation fails, and so does a
    fixed one that is still in the baseline. Letting the baseline grow is a gate change.
13. **Gate registry** (was 0011 point 6). `scripts/kit/gates.mjs` is the only gate table and equal to `gate:fast`/`gate:slow`.
14. **Live facts** (was 0011 point 7). `scripts/kit/feiten.mjs` supplies the facts every role starts with; prose that
    contradicts them does not count.

**Review on protected paths and status line**

15. *(withdrawn, see 0089 points 2, 3 and 5)* The diff guard no longer exists. A PR that touches a protected path or a test file
    needs the review of the code owner; a new push withdraws an approval.
16. *(withdrawn, see 0089 point 5)*
17. *(withdrawn, see 0089 point 2)* The agent pushes as a GitHub App.
18. *(withdrawn, see 0089 point 5)*
19. **The GitHub App.** No `workflows`, `administration` or `secrets` permission; an approval by the App does not count; the
    key is outside the repo and is never readable in the sandbox. The permissions are in 0089 point 2.
20. *(withdrawn, see 0089 point 5)*
21. *(withdrawn, see R-CI-05)* The link behind the status value is in point 22.
22. **Strict status line** (was 0031 decision 4). If the status line of an ADR is new or changed, then behind the
    status value there is only a date `(JJJJ-MM-DD)`, PR numbers `#<nr>` and links to existing ADRs with only the number as
    text, separated by `, ` or ` — `. Unchanged status lines stay valid. Specs fall outside it. This is an
    agreement that the reviewer checks (0089 point 8); no hook or check tests the form.
23. **`pr:verify` in an agent worktree** (was 0031 decision 5). Only untracked files under `werkmapNegeer` (exact paths
    or directory prefixes under `.claude/`, read from `main`) do not count as a dirty worktree; a tracked change still
    refuses. `.mcp.json` and `.claude/commands/` are not in it: the app decides that.
24. *(withdrawn, see 0089 point 5)*

**Database and rollout**

25. **Function catalog in pgTAP** (was 0011 point 10). Every function in `public` and `app` is `client` or `intern`; grants fit
    the class; every client function checks the actor; every `security definer` has `search_path = ''`.
26. **Setup and supply chain** (was 0011 point 12). `check-github` requires mandatory checks from GitHub Actions, `enforce_admins`
    and conversation resolution; scanner exceptions have a reason and an end date; secret scanning with Betterleaks;
    image on digest.
27. **Release guarded twice** (was 0011 point 13). `check-release-ci` before and after the build; `check-deployment-schema` fails closed
    and refuses a preview against the production database.
28. **Patterns** (was 0011 point 14). Idempotent mutations (request UUID before the network, receipt table with payload hash, advisory
    lock, tombstone) and client errors (allowlist fields, no PII, 5-minute dedupe, build SHA).

Deliberately not (was 0011): checks on SQL with regex (the template reads the catalog) and the full test set at every stop.

## Alternatives

- **Separate hooks per role with their own lists** (was 0011): lists drift apart, bypasses found again per hook.
- **Only CI as the guard** (was 0011): the agent learns only after a push that it hit a boundary.
- **An own diff guard next to `CODEOWNERS`** (was 0017): built and removed again; with the App, GitHub enforces the review (0089).
- **A label as approval** (was 0017): the agent sets the label itself with the same token.
- **`pr:verify` with `--untracked-files=no`** (was 0031): a forgotten new file drops out, a test too.
- **Only `settings.local.json`, turning hooks off, or shortening `voorReview` for everyone** (was 0033): a local `allow`
  does not lift a project `ask`; without hooks the denies go away too; in an app `.claude/**` and `scripts/**` must be closed.
- **Rails as a separate package** (was 0033): cleaner, but too early while the rails change daily.
- **Developer keeps deny outside `voorReview`, or also loosening unknown subagents** (was 0032): shifts work to the
  main session without extra protection; a wrongly named agent would bypass the role gate.

## Consequences

- The real boundary is the review of the code owner on GitHub plus their merge (0089). A developer subagent can change
  `src/core/**` and `deploy/**` without a prompt; there `CODEOWNERS` and the review protect (was 0032).
- An untracked file under an ignored path goes unnoticed in `pr:verify`; an untracked `.mcp.json` or
  `.claude/commands/` makes it refuse until the app decides (was 0031).
- In other runtimes the hooks do not work; there CI and GitHub are the only boundary (was 0033).
- A role gate that falters stops every Edit, Write, MultiEdit, NotebookEdit, Bash and MCP call, also in subagents
  and also `git status` and the read-only MCP tools from `mcpLezen`, until it works again (revised 2026-11-03). Reading (Read,
  Grep, Glob), starting a subagent and asking the owner keep working. Measured in the development container on 3 November
  2026, the script directly: median 0,2 s and maximum 0,3 s against a timeout of 10 s; the build PR measures the whole chain via the
  stub (spec AC-2). The session reports a block caused by a failure as a lesson and asks the owner; turning the hook off to be able to continue
  is not allowed (R-PRIN-09). Fallback: at the third lesson about a block caused by a failure, the owner decides. Going back
  to `"continue"` is a weakening: critical work, always an owner merge. The `ask` rule `Bash(gh pr merge*)` stays as an
  extra layer. In a cloud session without project hooks the role gate does not run at all (#462, [0072](0072-destructief-alleen-in-de-kooi.md)
  point 6); this decision changes nothing there.
- `check-github`, `check-release-ci` and `check-deployment-schema` (points 26–27) are decided, but not yet built.
