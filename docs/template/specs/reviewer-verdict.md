---
status: approved
namespace: reviewer-verdict
---

# The landing script knows what the reviewer decided

Part 2 of ticket 37 (`docs/plans/backlog/framework-refactor-tickets/37-verdict-and-outside-text.md`, box "Verdict"). Route: ultra
(hooks, role gate, landing script and rules about review; R-WORK-04, R-WORK-05). The tester writes the tests first; the owner lands the
PR. The owner said yes to the plan on 24 December 2026.

## Goal

`pnpm pr:merge` lands a PR only when the stop hook of the agent `reviewer` recorded an approval of exactly the head; the one exception is
the docs-only relief of point 6.

Need: today the script sees only a review package (agent-samenvoegen/AC-15), and the main session makes that file itself. Whether a
reviewer approved is an agreement. Tickets 09 (landing without a prompt) and 88 build on the proof.

**What it does and does not stop.** It stops mistakes (no review after a push, a report with "blocked" overlooked) and shortcuts through
the ordinary tools (Edit, Write, a Bash command that writes in `.git` or starts the hook). It does not stop an agent that writes a script
which forges a record, that hides the name of the hook in a variable (`F=werkstraat; node rails/hooks/$F.mjs …` passes the gate), that edits its local copy of `pr-merge.mjs`, or that tells a reviewer what to conclude. It proves that a reviewer
gave the verdict, not that the review was good. No text may call this enforced independence (R-ROLE-05).

## Roles and who sees what

| Who | Does |
|---|---|
| Agent `reviewer` | ends its report with one verdict line; writes nothing itself |
| SubagentStop hook (`rails/hooks/werkstraat.mjs`, run from `main`) | checks the line, records head and verdict |
| Main session | reads the report; cannot write the record with its ordinary tools; runs `pnpm pr:merge`, which reads it |
| Any other subagent, and the main session's own Stop | never gets a record: the hook records only for `agent_type` exactly `reviewer` |
| Owner | lands what the script refuses, as today |

## Data changes (with grants)

n/a — no database. The record is a local file in the git directory of the clone, see "Reuse and UX".

## Routes and error codes

n/a — no HTTP route of the app; the messages of hook and script are in "Reuse and UX".

## Integration

n/a — no external service; the verdict is read from the local disk, the reads from GitHub do not change.

## Copy the shape of

n/a — no app code, so no path from `docs/gouden-pad.md` applies. The kit shapes: `rails/hooks/lib/signal-answers.mjs` (a module that hook
and landing script share), `signalsCheck` with its optional `deps` in `rails/hooks/lib/werkstraat.mjs`, `reviewedReasons` in
`scripts/kit/pr-merge.mjs`, and `REPLACED_RESOLVE` with `startKitScript` in `rails/hooks/lib/rolhek.mjs`.

## Reuse and UX

No UI. No new dependency, script or rule id. Two modules, both under `rails/hooks/`, which `pr:merge` never lands and which the
anchor check of the role gate already covers:

- new `rails/hooks/lib/review-verdict.mjs` (builtins, `./bilingual.mjs` and `./signal-answers.mjs`, whose `unfenced` gets exported);
- `rails/hooks/lib/worktree-changes.mjs`, moved out of `scripts/kit/pr-verify.mjs`: `worktreeChanges({ root, base })` returns the paths that
  block, or `null` when git gives no status. It keeps every rule of `verifyWorktree`: `node_modules` left out (also a symlink), the empty
  sandbox placeholders (`SANDBOX_LEEG`) and `werkmapNegeer` from the trusted base. It reads with `gitText`, so stdout only: a warning of git
  on stderr is no change. `verifyWorktree` calls it and keeps its messages; `pr-verify.mjs` keeps exporting `werkmapNegeer` and
  `onbekendeWerkmapBestanden`. The hook passes the base of `trustedBase(root, undefined)` (its `.sha`); without a base the result counts as `null`,
  and also when git cannot give the changed files of the branch (`refs/remotes/origin/main...HEAD`): then nobody knows which runner checks
  to ask.

**1. The verdict line.** One line of the report, outside a code block, with nothing else on it but spaces around it:

| Line | Meaning | Recorded |
|---|---|---|
| `Verdict: approved <sha>` | this head may land | yes |
| `Verdict: approved subject to runner checks <sha>` | approved, runner evidence missing: the owner lands it (spec ci-bewijs) | yes |
| `Verdict: blocked <sha>` | something blocks | yes |
| `Verdict: spec only` | review of a spec or brief before the build: says nothing about a head | no |

`<sha>` is 7 to 40 lowercase hex characters: the head the reviewer read. The words are English only, also `blocking` in AC-3: the check is
new, so there is no older Dutch form to keep reading (R-CODE-10). `approved subject to runner checks` comes from the `reviewReport` concept.

**2. The record.** One file per head and reviewer: `<git common dir>/werkstraat/verdicts/<head>-<agent id>.json`, with
`<head>` 40 characters and `<agent id>` the `agent_id` of the payload (`^[A-Za-z0-9_-]{1,128}$`). Content:
`{"verdict":"<verdict>","package":"<sha256 of the package text>"}`, or `"package":null` without a package.

- Why there: the role gate refuses every write in a `.git` directory for every role (R-ROLE-03), all worktrees of the clone share it, and
  the hook already uses `werkstraat/`.
- Why no branch, time or package name: nothing decides on them. The package text starts with the branch, so its hash covers that.
- Why the sha in the line: the hook runs only at the end. Without the sha, a commit made during the review would be approved unread.

**3. Which verdict wins.** Each reviewer has one verdict per head: its latest. A head may land only when no reviewer's verdict on it is
`blocked` or `approved subject to runner checks`, and at least one is `approved` with the package as it is now. So a second reviewer
never lifts the block of the first. Two ways lift it: a new commit (a new head), or the same reviewer after it judged the answer to
its question (R-WORK-11). "The latest of all" is rejected: then asking again until someone approves works.

**4. Order and messages of the hook.** First, before any other check, a `Verdict: blocked <sha>` that `verdictOf` returns is recorded: a block may not get lost
because the report has a mistake in its form. Then the existing checks: heading, Signals, runner evidence. `Verdict: blocked` and
`Verdict: spec only` skip the runner evidence, because they approve nothing (this changes ci-bewijs/AC-1). Then the first three messages below, in
this order, each blocks the stop. Last, an approval is recorded. The fourth message is a `systemMessage`, because the reviewer cannot
repair those causes. Measured on 24 December 2026: the person sees that message, the main session does not; it meets the missing record at
`pnpm pr:merge`, and `agent-doorloop.md` says what to look at then. Verbatim:

- `Reviewer: end with exactly one verdict line, alone on its line and outside a code block: "Verdict: approved <sha>", "Verdict: approved subject to runner checks <sha>" or "Verdict: blocked <sha>", with the sha of the head you reviewed (7 to 40 characters); for a spec or brief review before the build "Verdict: spec only".`
- `Reviewer: an approving verdict cannot stand next to a list item that starts with "blocking": start a handled finding with "resolved", or write "Verdict: blocked <sha>".`
- `Reviewer: "Verdict: approved" needs runner evidence for every asked check (<checks>); without it write "Verdict: approved subject to runner checks <sha>".`
- `Reviewer: verdict "<verdict>" not recorded: <cause>. An unrecorded verdict is never an approval.`

| Verdict | `<cause>`, checked in this order |
|---|---|
| approving | `HEAD cannot be read` |
| approving | `it names <sha7> and HEAD of the session's worktree is <head7>; start the session in the worktree of the branch and have HEAD reviewed` |
| approving | `the hook got no agent id` |
| approving | `no review package for this head` |
| approving | `uncommitted changes in the worktree, or git status or the trusted base cannot be read` |
| blocked | `<sha> is no commit in this clone` |
| all | `writing failed (<error code or message>)` |

A block is recorded as easily as possible, an approval only when everything holds. Every sha and path that the hook takes from git is read
without the warnings git writes on stderr: glued to the value they would send the record to a file that the landing script never reads.

- `blocked` is recorded under the commit that its sha names (`git rev-parse --verify --quiet --end-of-options <sha>^{commit}`), whatever HEAD is; only
  a sha that names no single commit is not recorded. Without a valid agent id the id is `unknown`. `package` is the hash when that commit is
  HEAD and has a package, otherwise `null`; the landing script does not look at it for a block.
- An uncommitted change stops an approval because the reviewer reads files from the worktree: it may have approved text that is not in the head.

**Which worktree.** Measured on 24 December 2026: the payload `cwd` is the folder of the main session, also when the reviewer itself did
`cd` to another worktree. So an approval is recorded only when the session is in the worktree of the branch. Looking up the worktree by
the named sha (`git worktree list --porcelain`) is rejected: two worktrees can have the same head, the Signals and runner checks would have to
move along with it, and it gains nothing, because `pnpm pr:merge` also runs only from the worktree of the branch (the local HEAD must be the
head of the PR).

**5. Reasons of `pnpm pr:merge`**, verbatim, at most one, the first that applies:

- `the reviewer verdicts of the head <head7> cannot be read: the owner lands it`
- `a reviewer blocked the head <head7>: fix it and have the new head reviewed, or send your answer to that same reviewer`
- `the reviewer approved the head <head7> subject to runner checks: the owner lands it`
- `the review package of the head <head7> changed after the approval: have the agent reviewer review it again`
- `no reviewer verdict recorded for the head <head7>: have the agent reviewer review this head in a session with the project hooks, or the owner lands it`

**6. Where the hooks never run** (a cloud thread of a Project) there is no record. A PR with code there stays with the owner. A docs-only
PR keeps the relief of [ADR 0123](../adr/0123-not-measured-on-docs-only-prs.md). The verdict may be missing only when all of these hold:

1. the folder `werkstraat/verdicts` does not exist, so no reviewer stop was ever recorded in this clone. One record of any head,
   `blocked` included, ends the relief;
2. `landVerdict` gave no reason and gave the notice of signal-answers/AC-17. That already means: "refused then retried" is
   `unknown (no measurement data)` in the package of the head, every changed file is a document, and the temporary exception lifted nothing.

The landing then prints, after the existing notice:
`NOT PROVEN (spec reviewer-verdict): no reviewer verdict for the head <head7>, this clone has no verdict folder and the review package has no measurement data; accepted because the PR changes only documents`

The temporary exception of R-REPO-01 never lifts a verdict reason.

**7. Role gate.** Writing the record is refused already. Starting the hook by hand is not: `node rails/hooks/werkstraat.mjs subagent-stop`
with a payload of its own passes for the main session and the developer (measured on `35bbc037`). New refusal for every role, id
`kit-script`:
`The stop hook of a subagent is started only by Claude Code: started by hand it could record a reviewer verdict (spec reviewer-verdict)`

**8. No ADR (R-WORK-06).** No contract between zones of the app (A1), no data, role or provider (A2). The script refuses more, and the
relief of point 6 keeps what already lands today, so no check gets weaker (A3). No accepted ADR changes (A4): 0069 and 0093 got earlier
conditions through a spec too.

**9. Texts.** `.claude/agents/reviewer.md` (3,894 of 3,900 bytes; with the texts below 3,896). In "Report", the part from ``or `goedgekeurd`` to the end becomes:
``or the checks in a code block. Last line: `Verdict: <v> <sha>`, `<v>` is `approved`, `approved subject to runner checks` or `blocked`; spec or brief: `Verdict: spec only`.``
Cuts that pay for it, without losing a rule (`Start with the facts` stays: `agents.test.ts` and `leespad-feiten.mjs` read it):

| Now | Becomes |
|---|---|
| `Read-only review, clean context. Checks route and docs/dod.md after the build; reads spec or brief before it (R-WORK-07).` | `Read-only review, clean context; spec or brief before building (R-WORK-07), code after.` |
| `Budget: at most 25 tool calls` | `Budget: max 25 tool calls` |
| `without a prior decision PR is blocking.` | `without a decision PR: blocking.` |
| `; out of budget: deliver, name what was not checked.` | `; then deliver, name what was not checked.` |
| `Slow or superfluous: place ` | `Slow or superfluous: ` |
| `Per finding blocking or minor; owner decisions (question, options, recommendation).` | `Owner decisions: question, options, recommendation.` |
| `resolved or not (0105)` | `resolved or not` |

Other texts, each in its own words and with the limit of "What it does and does not stop":

- `.claude/skills/deliver/landing.md` step 2: `(agreement; the script does not check this)` becomes
  `(the script reads the verdict that the reviewer's stop hook recorded, spec reviewer-verdict; it stops mistakes, not a forged record)`.
- `docs/framework.md`: R-REPO-01 names the recorded verdict next to the review package; R-ROLE-05 says the stop gate records the verdict
  and that this proves no independence.
- `docs/operations/agent-doorloop.md`: the review package section gets the verdict line, where the record is, that the session must be in the
  worktree of the branch when it starts the reviewer, which verdict wins and point 6;
  "Temporary exception" says that a verdict reason is never lifted.
- A changelog fragment. Ticket 37: the box "Verdict".

## Acceptance criteria

Hook tests use fake `deps` as `test/hooks/werkstraat-signal-answers.test.ts` does. In them `deps.recordVerdict(record)` is new and
optional: it returns `null` when the record was written, otherwise the cause as text. Without it `reviewerStop` asks for no verdict and
records none; only the skipped runner evidence of AC-4 holds then too. `deps.worktreeChanges()` is new: the result of `worktreeChanges`.

- **reviewer-verdict/AC-1** — `verdictOf(message)` returns `{ verdict, sha }` for each of the four lines of point 1 (`sha` `null` for
  `spec only`). It returns `null` for: no line; two verdict lines, also equal ones; a line inside a code block; `Verdict: Approved abcdef1`;
  a sha of 6 characters or with capitals; `Verdict: approved` without a sha; text after the sha; `**Verdict: approved abcdef1**`; a
  valid line next to a second line that starts with `Verdict:` and is malformed. Spaces around the line are allowed.
  Test: `test/hooks/review-verdict.test.ts`
- **reviewer-verdict/AC-2** — A report that passes the heading, Signals and runner checks and for which `verdictOf` gives `null` blocks
  with the first message of point 4, and nothing is recorded. When one of those earlier checks blocks, its reason stays the only one and
  no approval is recorded; a `blocked` line in that same report is (AC-7). Test: `test/hooks/werkstraat-verdict.test.ts`
- **reviewer-verdict/AC-3** — An approving verdict (both forms) blocks with the second message when a line outside a code block is a list
  item (`-`, `*`, `1.` or `1)`) whose text starts, after any `*`, `_` or backtick and ignoring case, with the whole word `blocking`, unless
  after markup, `:` and spaces only `none` follows (a full stop allowed). So `- **Blocking** src/a.ts:1: x` and
  `- blocking: none of the tests fail` block; `- Blocking: none`, `- **Blocking:** none.`, `- resolved: blocking finding 1`, `- minor: x`,
  `No blocking findings` and `- nonblocking: x` do not. `Verdict: blocked` never gets this message.
  Test: `test/hooks/werkstraat-verdict.test.ts`
- **reviewer-verdict/AC-4** — With a diff in `db/`: a report with the checks in a code block, no evidence line and `Verdict: approved <sha>`
  that also names the reservation blocks with the third message, `<checks>` as in ci-bewijs/AC-1. With
  `Verdict: approved subject to runner checks <sha>` as its only mention of the reservation it passes, and so does `Verdict: approved <sha>`
  with an evidence line per asked check on HEAD. `Verdict: blocked <sha>` and `Verdict: spec only` pass without evidence and without a
  reservation; the same report without a valid verdict line still blocks with the reason of ci-bewijs/AC-1.
  Test: `test/hooks/werkstraat-verdict.test.ts`
- **reviewer-verdict/AC-5** — With a clean worktree, a package of the head, an agent id and a sha that starts HEAD, each of the three
  verdicts with a sha calls `recordVerdict` exactly once with `{ head, agent, verdict, package }`: the full HEAD, the `agent_id`, the
  verdict and the sha256 of the package text; the stop passes without a message. `Verdict: spec only` passes without a call and without a
  message. Test: `test/hooks/werkstraat-verdict.test.ts`
- **reviewer-verdict/AC-6** — For both approving verdicts each cause that point 4 lists for them, except the write failure, gives the fourth
  message with that cause, no block and no call; with two causes at once the first in the table. Fixtures: `git rev-parse HEAD` fails; another sha; `agent_id`
  absent, or `../x`; `reviewPackage` gives `null`; `worktreeChanges` gives a path, or `null`. A `recordVerdict` that returns a cause gives the message with it. Next to the notice of signal-answers/AC-6
  both texts are in one `systemMessage`, that notice first, with a space between. Test: `test/hooks/werkstraat-verdict.test.ts`
- **reviewer-verdict/AC-7** — `Verdict: blocked` is recorded once per stop, under the full commit its sha names: with HEAD at that commit, with
  HEAD at another commit (`package` `null`), without a package, with uncommitted changes, without a valid agent id (`agent` `unknown`),
  and in a report that then blocks on the heading or on Signals. A report for which `verdictOf` gives `null` holds no valid block:
  nothing is recorded and AC-2 answers. A sha that git does not resolve to one commit, or a
  `recordVerdict` that returns a cause, gives the fourth message with that cause, next to a block reason if there is one.
  Test: `test/hooks/werkstraat-verdict.test.ts`
- **reviewer-verdict/AC-8** — `writeVerdict(dir, record)` makes the folder and writes the file of point 2: it first deletes the reviewer's
  own older file when that holds `approved`, then writes a temporary file in the same folder and renames it; any error throws, and so does
  a `head` that is not 40 lowercase hex characters, before anything is written. A second verdict of the same reviewer
  on the same head replaces the first, and one of another reviewer or head leaves it alone. When the write or the rename
  fails, an older `approved` is gone, and an older `blocked`, reservation or unreadable file still stands. Test: `test/hooks/review-verdict.test.ts`
- **reviewer-verdict/AC-9** — `readVerdicts(dir, head)` returns the list of `{ verdict, package }` of that head, `[]` when the folder exists
  without one, `null` only when the folder does not exist (ENOENT), and `undefined` when the folder cannot be listed for another reason or
  a file of that head cannot be read, is no JSON, or has another verdict word or a `package` that is neither `null` nor 64 lowercase hex
  characters. A temporary file and a file of another head do not count, also a broken one. Test: `test/hooks/review-verdict.test.ts`
- **reviewer-verdict/AC-10** — The real hook (`node rails/hooks/werkstraat.mjs subagent-stop`, in the shape of signal-answers/AC-13) on a
  temporary repository with `refs/remotes/origin/main` set (without it there is no trusted base and no approval) writes the file for a reviewer's approval, and from a linked worktree into the folder of the main checkout. With
  `werkstraat/verdicts` made as a file instead of a folder it exits 0 with the message `writing failed (…)`. From a session whose `cwd` is
  the main checkout, a `blocked` on the head of the linked worktree is recorded under that head and an approval is not. The same payload with
  `agent_type` `developer`, `general-purpose`, `Reviewer`, `x:reviewer` or absent, or as event `stop`, writes nothing. An approval is not
  recorded, with the cause about uncommitted changes, when a tracked file is changed, without `refs/remotes/origin/main`, and when that ref
  has no history in common with HEAD. With a git that writes a warning on stderr, a `blocked` and an approval each still land in their own file.
  Test: `test/hooks/werkstraat-verdict-script.test.ts`
- **reviewer-verdict/AC-11** — The role gate refuses, for the main session, developer, tester, architect, docs, reviewer and an unknown
  agent, a command that names both `werkstraat.mjs` (also through a glob) and `subagent` and in which not every part starts nothing (`startNiets`),
  with the text of point 7. Built as two calls of `startKitScript` that must both be true: one with only the file name, one with only the word.
  Refused: `node rails/hooks/werkstraat.mjs subagent-stop < x.json`, `node .claude/hooks/werkstraat.mjs subagent-stop`,
  `bash -c "node rails/hooks/werkstraat.mjs subagent-stop"`, `S=subagent-stop; node rails/hooks/werkstraat.mjs $S`,
  `node rails/hooks/werkstr*.mjs subagent-stop`. For the main session the text does not appear on
  `grep -n subagent-stop rails/hooks/werkstraat.mjs`, `pnpm exec eslint rails/hooks/werkstraat.mjs`,
  `node rails/hooks/werkstraat.mjs session-start`, `git log -- rails/hooks/werkstraat.mjs` and
  `git commit -m "fix subagent-stop in werkstraat.mjs"`. Writing, copying to and deleting
  `.git/werkstraat/verdicts/a.json` is refused for the main session (existing behaviour, pinned here).
  Test: `test/hooks/rolhek-verdict-hook.test.ts`
- **reviewer-verdict/AC-12** — `verdictReasons(verdicts, { head, packageText })` in `scripts/kit/pr-merge.mjs` is pure and gives `[]` or one
  reason of point 5: `undefined` the first; any `blocked`, also next to an `approved`, in both orders, and also with another package
  hash, the second; else any reservation, also next to an `approved`, the third; else approvals of which none has the sha256 of
  `packageText`, the fourth; `[]` or `null` the fifth; one approval with that hash no reason. When `packageText` is no text, approvals
  give no reason: the head check or the Signals reason refuses then. Test: `test/scripts/pr-merge-verdict.test.ts`
- **reviewer-verdict/AC-13** — `mergeVerdict` takes `verdicts` and adds the reason after the route reasons and before the thread reason;
  without the key it counts as `undefined`, so it refuses. On a PR where every other check passes: a matching approval lands, the other
  states each give exactly their reason, also with an owner path that the temporary exception lifted; with a reason there are no
  notices. Test: `test/scripts/pr-merge-verdict.test.ts`
- **reviewer-verdict/AC-14** — `recordedVerdicts(root, head)` in `scripts/kit/pr-merge.mjs` gives the result of `readVerdicts` on the
  `werkstraat/verdicts` folder in `git rev-parse --git-common-dir`, `undefined` when git fails. On a temporary repository a verdict
  written through the main checkout is read from a linked worktree and the other way round. `main()` passes its
  result on unchanged, so `undefined` stays `undefined`.
  Test: `test/scripts/pr-merge-verdict.test.ts`
- **reviewer-verdict/AC-15** — The relief of point 6: with `verdicts` `null` and a docs-only PR whose Signals answer is "not measured",
  `mergeVerdict` gives no reason and two notices, the one of signal-answers/AC-17 and then `NOT PROVEN …`. The fifth reason comes instead
  with `verdicts` `[]`; with a code file in the PR; with a measured "refused then retried"; with an owner path or spec status line that the
  temporary exception lifted; and next to any other reason of `landVerdict`. A `blocked` record or `undefined` gives its own reason
  on that same docs-only PR. Test: `test/scripts/pr-merge-verdict.test.ts`
- **reviewer-verdict/AC-16** — `.claude/agents/reviewer.md` names `Verdict:`, the three verdict words and `Verdict: spec only` in its
  section "Report" and stays within 3900 bytes. `landing.md` of the skill `deliver` no longer says that the script does not check the
  approval. It, R-REPO-01, R-ROLE-05 and the review package section of `docs/operations/agent-doorloop.md` name this spec.
  Test: `test/rails/reviewer-verdict-docs.test.ts`
- **reviewer-verdict/AC-17** — `worktreeChanges({ root, base })` on a temporary repository gives `[]` for a clean worktree, an untracked empty
  `.bashrc`, an untracked path on `werkmapNegeer` of the base and a `node_modules` symlink; also `[]` when git writes a warning on stderr and
  exits 0; the path for a changed tracked file, an untracked file and a `.bashrc` with content; `null` outside a repository. The real hook
  records an approval with the empty `.bashrc` in place. Test: `test/hooks/worktree-changes.test.ts`

Existing tests that change (R-TEST-02, reason: `mergeVerdict` now also asks for a verdict; no expected outcome changes):

- `test/scripts/pr-merge-gesprekken.test.ts`: `DOEL` gets `verdicts` with one approval that has the sha256 of `PACKAGE`.
- `test/scripts/pr-merge-route.test.ts`: the helper `verdict` adds `verdicts` with one approval that has the sha256 of the `packageText`
  it gets.

The tests of `verifyWorktree`, `werkmapNegeer` and `onbekendeWerkmapBestanden` do not change: they import from `pr-verify.mjs`.
`landVerdict` does not change, so `pr-merge-not-measured.test.ts`, `pr-merge-signals.test.ts` and `pr-merge-vloer.test.ts` stay as they
are. The third report of `test/hooks/werkstraat-signal-answers-script.test.ts` now blocks on the verdict line; what it asserts (not
blocked on Signals, one metrics line) stays true.

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| A commit during the review | an approval names the old head: not recorded, notice (AC-6); a block stays with the old head, and the new head has no approval | n/a |
| The session is in another worktree than the branch, also when the reviewer did `cd` | an approval is not recorded and the cause says where to start (AC-6); a block is recorded (AC-7) | n/a |
| The package made again after the approval, also with the same route | refused until a review of it, because route or Signals may differ (AC-12) | n/a |
| The package made again while the review runs | not seen: the hook hashes the package at the end | n/a |
| Two reviewers at once on one head | a file each, so no lost write; a block or reservation wins (AC-8, AC-12) | n/a |
| A reviewer that blocked can no longer be reached | a new commit with a review of that head, or the owner lands it | n/a |
| A reviewer in spec review mode writes `Verdict: approved` anyway | counts for that head only; every build commit makes a new head, and a spec status line is the owner's | n/a |
| The reviewer runs out of turns before a valid report | nothing recorded: refused | n/a |
| A reviewer that approved gets a follow-up, its stop is refused and it never finishes | its older approval stays, unless that stop named `Verdict: blocked` (recorded first). Known limit: the main session has a refused report in hand | n/a |
| A finding written in Dutch (`- Blokkerend: …`) next to an approval | not seen (AC-3): only the verdict line counts | n/a |
| A reviewer writes `Verdict: blocked` and, after a refused stop, `Verdict: spec only` | the block stays: the safe side; the next commit makes a new head | n/a |
| The clone is thrown away, or landing happens from another clone | no record there: refused, unless point 6 holds. A `blocked` in another clone is not seen | n/a |
| A docs-only PR without hooks that is also refused for something else | the fifth reason is printed too and goes away with the other one (AC-15) | n/a |
| A `blocked` that cannot be written (full disk, no rights) | notice in the hook output; the report itself says `blocked`. An approval by another reviewer on that head, or the docs-only relief, would still land: known limit | n/a |
| A record without its reviewer, written by an own script | not seen; see "What it does and does not stop" | n/a |

**Transition.** The hook runs from `main`, so it records only after this PR has landed, and only in a session started after that. An open
branch reviewed before has no record and is refused with the fifth reason: make the package again in a new session and have the head
reviewed once more. No grace period: it would be a door that skips the check. The owner lands this PR itself, as every PR with `rails/hooks/`.

## Also affects

- Living specs, changed with this one: agent-samenvoegen/AC-16 (what `mergeVerdict` adds), ci-bewijs point 1 and AC-1 (two
  verdicts skip the evidence) and signal-answers/AC-6 (the verdict check comes after it, only a `blocked` is recorded before it).
- Checks: `pnpm ratchet` (ac-toets, spec-koppen, `parser-keywords`: `werkmapNegeer` moves from `pr-verify.mjs` to the new module), `typecheck`, `lint`, the budgets of `reviewer.md`
  and of the skill `deliver`, and the floor list (`scripts/kit/pr-merge.mjs` is a floor file). No `check:migrations`, `check:secdef`,
  policies, `test/security/resources.ts` or permission test: no database and no route.
- R-ROLE-10 and R-ROLE-11: the new refusal strips no more text than the gate already does. Accepted false positive: one command that
  names both words and also starts something, such as `pnpm lint && grep -n subagent rails/hooks/werkstraat.mjs`; route: two commands.
- Ticket 09 can drop the `ask` rule after this; ticket 88 can use the record. Neither is part of this PR.

## Out of scope

- The boxes "Outside text" (spec outside-text) and "Endpoints" of ticket 37; tickets 09 and 88.
- The starter. It has no stop hook and no review package, and `starter/scripts/kit/pr-merge.mjs` checks no review. "A reviewer approved
  exactly the head" in its `landing.md` stays a rule, not a check, and the starter claims no more than that. The follow-up belongs in
  ticket 37 as an open point: it needs a stop hook in the starter first.
- Signing the record or keeping it outside the reach of a script; deleting old records (small files, left like the other keys in
  `werkstraat/`).

## Test plan

1. Measured before the build (24 December 2026, `claude -p` with one logging SubagentStop hook and an agent `reviewer`): the stop and
   the stop after a follow-up to the same agent both have `agent_id`, with the same value, `agent_type` `reviewer` and the new
   `last_assistant_message`. So the same reviewer can replace its own verdict. The payload `cwd` was the folder of the main session, also
   for a reviewer that did `cd` to another worktree. So start the session of point 4 in the worktree of the branch.
2. The tester writes AC-1 to AC-17 first, against stubs with the final signatures, so that they fail on an assertion.
3. `pnpm exec vitest run test/hooks test/scripts test/rails`, `pnpm typecheck`, `pnpm lint`, `pnpm ratchet`.
4. After landing, in a new session: one PR without an owner path from review to `pnpm pr:merge`, once before the review (fifth reason)
   and once after it (lands).

## Open questions

None. Decided by the owner on 24 December 2026: the hook records, the script reads, honest wording about forging, code PRs without hooks
stay with the owner, and the docs-only relief stays with a printed notice.
