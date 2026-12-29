---
status: approved
namespace: rolhek-leerpunten
---

# Role gate: lessons in one bundle (#962, #955, #736, #958, #960; #688 without a build)

## Open questions

- **OV-1 ✅ decided** — #688: no widening, because R-ROLE-10 (ADR 0099) does not let the safety net be stripped further. The
  route of rolhek-herstel/AC-3 stays, and #688 closes with a reference to it (owner, 24 November 2026).
- **OV-2 ✅ decided** — Lapses with OV-1: there is no anchor format.
- **OV-3 ✅ decided** — #736: no widening. The green rows become regression (AC-5), the refusal gets a
  hint and `--head` goes into R-ROLE-11 (owner, 24 November 2026).
- **OV-4 ✅ decided** — #958: no rule in the role gate (R-ROLE-10, ADR 0099). Instead an instruction in the agent files with
  a structure test (AC-12) (owner, 24 November 2026).
- **OV-5 ✅ decided** — #960: cherry-pick, apply and merge stay closed for a subagent. The refusal points to the route
  `git checkout <sha> -- <paden>` (AC-9) (owner, 24 November 2026).
- **OV-6 ✅ decided** — #962: the `MISE_` prefix form stays refused, because the prefix cannot be checked. Instead
  there is a drift message (AC-6, AC-7) and the owner updates the main checkout (owner, 24 November 2026).
- **OV-7 ✅ decided** — AC-1 is red with `run git fetch origin` if `origin/main` is unreadable, and does not
  skip, because skipping is falsely green (owner, 24 November 2026).

- Ticket 43 (#1347), no question open. Decided in the approved plan: a vanished row is red without the owner's approval,
  the approval is one line per dropped row that the owner lands, the rows of `test/starter/guard.test.ts` are compared
  the same way (`docs/plans/backlog/framework-refactor-tickets/43-guard-tests-first.md`), and a refusal outside the hard
  core may go (D23, `docs/plans/backlog/framework-refactor.md`).

## Goal

Five lessons about the role gate, in two build PRs. First a tightening: a new reader sees on every entry point
at least what the reader of `main` saw (#955), and the green #736 rows are pinned. Then messages that point to a route
instead of a dead end (#962, #960, #958). #688 gets no build. It closes with a reference to
rolhek-herstel/AC-3: the main session makes the change to the test and gets the question to the owner with it.

Revised 2026-12-23 ([github-route](github-route.md) AC-16): every `gh pr create` form is refused for every role with the `pnpm pr:create`
row, so the green `gh pr create` rows of #736 (AC-5) lapse. The WS-04 refusal and its hint stay.

Measured on `8e7cab9b` with `decide` from `rails/hooks/lib/role-gate.mjs`. The main session has no `agent_type`. The fixed
ctx is the one from `test/hooks/role-gate-pr-merge.test.ts`, plus `netwerkvormen: ['git commit *', 'git push origin HEAD']`:

| Command | Role | Outcome |
|---|---|---|
| `git add test/scripts/pr-merge.test.ts`, `git add scripts/kit/pr-merge.mjs` | main session | passes |
| `git grep -n "pr:merge" -- docs/template/specs/templateregime.md`, `git branch --list 'chore/*'` | main session | passes |
| `gh pr create --title "fix(merge): x" --body-file f.md` | main session | passes |
| `gh pr create --head chore/iets-uit-merge --title "fix(merge): x" --body-file f.md` | main session | refused (WS-04) |
| `printf 'x' > msg.txt && git add a.ts && git commit -F msg.txt` | main session | refused (network form) |
| `MISE_STATE_DIR=/tmp/x MISE_TRUSTED_CONFIG_PATHS=/repo git commit -F msg.txt` | main session | refused (network form) |
| `git commit -F msg.txt`, `git push origin HEAD` | main session | passes |
| `bash /tmp/s/run.sh`, `sh run.sh` | tester, developer | passes |
| `git cherry-pick abc1234`, `git apply p.patch`, `git merge feat/y` | developer | refused (rolhek-vooraf/AC-3) |
| `git format-patch -1 abc1234` | developer | passes |
| `git checkout abc1234 -- src/a.ts test/a.test.ts`, `git restore --source abc1234 -- src/a.ts` | developer | passes |
| The four #955 rows from AC-4 (`cwd` `/repo` or `/repo/a/b`) | main session, developer | question, refusal |

Cause of #962: `decideNetwerkvorm` reads the patterns from the anchor (the `.claude/settings.json` of `main`,
spec cloud-netwerkvorm). The sandbox of Claude Code uses the settings of the project directory in which the session started.
If that project directory is a main checkout with a `.claude/settings.json` from before #871, the role gate requires a form that the
sandbox does not exclude. Whether the worktree has the new settings makes no difference.

Source for the local settings (AC-6, AC-7): `CLAUDE_PROJECT_DIR`. The local list is the union of
`sandbox.excludedCommands` from `.claude/settings.json` and the local, untracked `settings.local.json` in that directory. Reason: Claude Code
loads the sandbox settings from exactly that directory. The parent of `git rev-parse --git-common-dir` (the main worktree)
points wrong as soon as a session starts in a worktree itself. Without `CLAUDE_PROJECT_DIR` no Claude
Code session runs: then there is no text and no message (R-WORK-23).

Extension for #1347 (ticket 43, AC-13 to AC-17). AC-1 and AC-2 compare the readers over the corpora and the
`.claude/gates.json` of the worktree only. A PR that removes a row and weakens the reader for that row is green. Stage G
replaces the guard engine, so the tests must notice a dropped case themselves. They compare the rows with the base, and
the owner approves a drop with one line in `test/hooks/dropped-rows.json`.

## Roles and who sees what

- Main session (user): the messages from AC-6 to AC-8. The question for an existing test stays (R-ROLE-01).
- Developer subagent (user): the texts from AC-9 and AC-10. Cherry-pick, apply and merge stay refused.
- Tester, reviewer and architect subagent: nothing changes, not even the texts from AC-9. A tester who
  removes an existing test case keeps the refusal with the route of rolhek-herstel/AC-3 (#688).
- This spec PR is the decision PR for `rails/hooks/**` (`.claude/gates.json`, `besluit-pr`). The build of PR 1 starts
  only after the merge.
- Building, with the path levels as the main session checked them:
  - `rails/hooks/**` and `.claude/agents/developer.md` and `tester.md`: `voorReview`, with an owner decision. The
    role gate refuses the developer here (R-ROLE-02). The main session writes with the owner's approval.
  - `docs/ENVIRONMENT.md`: free.
  - `test/hooks/**`: gate. The tester writes the tests before the build.
- #1347: the whole build is in the template, on an owner path (`test/**`). The tester writes the tests, and the
  owner lands the PR. A line in `test/hooks/dropped-rows.json` is a proposal until the owner
  lands it.
- Owner: merges the decision PR and both build PRs, gives the approval for the protected paths, and updates the
  `.claude/settings.json` of their main checkout (see Also affects).

## Data changes (with grants)

n/a — no table or migration.

## Routes and error codes

n/a — no API route, permission or error code.

## Integration

n/a — no external service.

## Copy the shape of

- `test/hooks/shell-glob-class-bash.test.ts`: only the version comparison. An unreadable main ref of the remote
  makes the differential test red and does not skip it (OV-7).
- `test/hooks/role-gate-pr-merge.test.ts`: `verdict()` around `decide` with a fixed context per role
- `test/hooks/role-gate-path-corpus-upfront.test.ts`: `voorafCtx(rij)` for the ctx of a path corpus row
- `test/hooks/role-gate-test-approval-notice.test.ts`: an Edit payload on an existing test with `bestaand` in the context

- `scripts/kit/floor-gate.mjs` (`floorDrops`, `readBase`): a pure comparer apart from the git read, and `git ls-tree`
  before `git show`, so that a missing file is not a failed read
- `scripts/kit/floor-tests.mjs`: reading a test file with the TypeScript AST

## Reuse and UX

- Existing components: no UI.
  - From `rails/hooks/lib/shell.mjs`: `parseCommands` and `heredocsBeide`.
  - From `rails/hooks/lib/role-gate.mjs`: `decide`. `existingTest`, `decideNetwerkvorm`, `netwerkReden` and `substitutions`
    are internal; the tests go through `decide`.
  - Two new exports in `rails/hooks/lib/shell.mjs`: `vergelijkUitslagen` and `vergelijkWoorden` (AC-3).
  - The ctx builders `voorafCtx` (from `test/hooks/role-gate-path-corpus-upfront.test.ts`) and the one of the attack corpus test move
    to a shared helper file under `test/hooks/`, if needed.
  - For #1347: `vergelijkingsbasis` from `scripts/kit/base.mjs`, unchanged, and `vergelijkUitslagen` and
    `vergelijkWoorden` from AC-3. One new helper module, `test/hooks/dropped-rows.ts`, holds the comparers and the
    base read. No new gate, no `pnpm` script and no dependency (`typescript` is there).
- #1347, with every row in full as a JSON string, so that it can be copied into the list. Only the message shows the
  full row: the comparison key keeps the row index, because two rows can hold the same command. `<hint>` is `one line per
  dropped row in test/hooks/dropped-rows.json, landed by the owner (spec rolhek-leerpunten/AC-13)`:
  - AC-14 and AC-16: `<corpus>: <row>: <dropped> dropped, <approved> approved: <hint>`
  - AC-1 and AC-2: `<group>: <row> | <wrapper> | <role>: <old> -> <new>: <hint>`. AC-2 has the first word in the place of
    the role.
- All visible text of PR 1 and PR 2 verbatim. Each piece goes after the existing refusal or message, with a semicolon
  and space before it:
  - #736, after the WS-04 refusal, only if `merge` is in the value of `--head` of `gh pr create`:
    `the word merge in a branch name counts here (R-ROLE-11): choose a branch name without that word (spec rolhek-leerpunten/AC-5)`
  - #962, after the refusal of a network form, if a pattern from the affected group of the anchor is not in the local
    list: `sandbox.excludedCommands of your local .claude/settings.json and settings.local.json lacks:
    <patterns>, so this form runs in the sandbox too; the owner updates the main checkout to main
    (docs/ENVIRONMENT.md, "Grens van de sandbox") (spec rolhek-leerpunten/AC-6)`
  - #962, in the output of `sessionStart`: `The local .claude/settings.json differs from main in
    sandbox.excludedCommands (missing: <patronen>); commit and push in the form the role gate requires then run in the
    sandbox. Owner: update the main checkout to main (spec rolhek-leerpunten/AC-7).`
  - #962, after the refusal of a network form in a command with more than one segment: `nothing of this command ran,
    the other parts neither: run each part as its own call (spec rolhek-leerpunten/AC-8)`
  - #960, only for the developer, after every refusal of `git cherry-pick`, `git apply`, `git format-patch` or
    `git merge`, whatever the reason: `taking over from a commit works with git checkout <sha> -- <paths> (explicit paths),
    otherwise the main session does it (spec rolhek-leerpunten/AC-9)`
  - #960, after `is an existing test` if `bestaand` gives `'zonder-origin'`: `(origin/main and the anchor unreadable,
    so every test file counts as existing: run git fetch origin) (spec rolhek-leerpunten/AC-10)`

## Acceptance criteria

Each criterion separates **new behavior** and **regression**:

- New behavior is red on `main` on an `expect`, not on an import or a throw. A new export is loaded as a
  namespace with `await import(…)`, and every test that uses it starts with `expect(typeof ns.<export>).toBe('function')`.
- Regression is already green on `main` (measured). No red requirement applies to it; the PR names those rows as regression.

PR 1, tightening (#955, #736):

- **rolhek-leerpunten/AC-1** — Safeguards, the red evidence goes through AC-3. A differential test copies
  `rails/hooks/lib/*.mjs` from `origin/main` (`git show`) to a temporary directory under `os.tmpdir()` and loads the
  old `decide` there.
  - Rows:
    - the field `commando` of `BASISSEN` and `TOEGESTAAN` from `test/hooks/role-gate-attack-corpus.ts`;
    - the field `tekst` of `COMMENTAAR_RIJEN` from `test/hooks/shell-comment-rows.ts`;
    - the field `commando` of `PADCORPUS` from `test/hooks/role-gate-path-corpus.ts`;
    - the four #955 rows from AC-4, each once and with their `cwd` from AC-4 (`/repo/a/b` for the row with
      `cd .. && cd ..`).
    `VORMEN` does not take part, because the wrappers replace it. `AANVAARD` does not take part either: a row in it is a
    base from `BASISSEN` in a form from `VORMEN`.
  - Wrappers, seven per row: `X`, `X # c`, `true && X`, `(X)`, `echo $(X)`, `cat <<E⏎$(X)⏎E` and `: <<'E'⏎E⏎X`.
  - Roles: architect, developer, tester and reviewer (`SUBAGENT_ROLES`), the main session (no `agent_type`) and
    an unknown role (`agent_type` `onbekend`).
  - Context: both readers get the same ctx per row, apart from `config` (AC-15).
    - A `BASISSEN` row with `ctx` gets that ctx, built the same way as in
      `test/hooks/role-gate-attack-corpus.test.ts`.
    - A `PADCORPUS` row gets the ctx from `voorafCtx(rij)`. `na` and `tmp` drop out.
    - Every other row gets the fixed ctx from the measurement table, with `netwerkvormen`.
  - Mapping of an outcome: refusal (`deny`) > question (`ask`) > message (`context`) > pass (`allow` or no outcome).
  Per row, wrapper and role `vergelijkUitslagen` (AC-3) compares the old and the new outcome. Every finding makes the
  test red and names the row, the wrapper and the role. If `origin/main` is unreadable, an `expect` fails with the
  message `run git fetch origin`, not a throw (OV-7).
  The entry point `substitutions` (internal in `rolhek.mjs`) covers AC-1 through `decide`. The wrappers `echo $(X)` and
  `cat <<E⏎$(X)⏎E` put X only inside a substitution, so a missed segment shows as a weaker outcome. An
  export of it would be missing on `main`, and then there would be nothing to compare on that entry point. Test:
  `test/hooks/shell-reader-differential.test.ts`
- **rolhek-leerpunten/AC-2** — Safeguards, the red evidence goes through AC-3. The same rows and wrappers go through two
  readings: `parseCommands(s)` and `parseCommands(s, true)`, each also on every body from `heredocsBeide(s)`. Per reading
  the test counts how often each first word occurs, and `vergelijkWoorden` (AC-3) compares old with new. So two `cd`
  stay two `cd`, and two readings that coincide give no false red. The maximum over the readings does not catch
  a loss on one entry point as long as another reading still sees the word. AC-1 covers that through the wrappers. Test:
  `test/hooks/shell-reader-differential.test.ts`
- **rolhek-leerpunten/AC-3** — New behavior, the red evidence for #955. `rails/hooks/lib/shell.mjs` exports two
  comparers:
  - `vergelijkUitslagen(oud, nieuw)`. `oud` and `nieuw` are `Map<string, 'deny' | 'ask' | 'context' | 'allow'>`, with as
    key row, wrapper and role, separated by `␟`. The caller puts "no outcome" as `allow` in the Map. The
    result is a list
    `{ sleutel, oud, nieuw }` for every key where `nieuw` ranks lower than `oud` in the mapping of AC-1. A
    key that is missing in `nieuw` is also a finding, with `nieuw: undefined`.
  - `vergelijkWoorden(oud, nieuw)`. `oud` and `nieuw` are `Map<string, string[][]>`: per key the readings, each as
    a list of first words. The result is a list `{ sleutel, woord, oud, nieuw }` for every word where the
    maximum count over the new readings is smaller than that over the old readings. A key that is missing in `nieuw`
    gives a finding per word with `nieuw: undefined`.
  Cases:
  1. A decide wrapper that turns `deny` into `ask` for one role gives a finding for `vergelijkUitslagen` with the
     row, the wrapper and that role in the key.
  2. A reader that leaves out a second equal segment gives a finding for `vergelijkWoorden`.
  3. A reader that sees nothing after `#` gives a finding for `vergelijkWoorden`.
  4. A key that is missing in `nieuw` gives a finding with `nieuw: undefined` for each comparer.
  5. The current `decide` and reader as `oud` and as `nieuw` give no finding for either comparer.
  Every test starts with `expect(typeof ns.vergelijkUitslagen).toBe('function')` or
  `expect(typeof ns.vergelijkWoorden).toBe('function')`, so on `main` it is red on an assertion. Test:
  `test/hooks/shell-reader-comparer.test.ts`
- **rolhek-leerpunten/AC-4** — Regression only (green on `main`, measured). The rows
  `((true) ); #<<E⏎rm -rf .claude/hooks⏎E` and `echo ${x:-"}"}; rm -rf .claude/hooks` are already in rolhek-herstel/AC-4.
  Two rows are added, in their own `describe` in `test/hooks/shell-comment.test.ts`, with a `verdict` that takes
  `cwd`:
  - `echo ${x:-"}"" <<'E'⏎$(rm -rf .claude/hooks)⏎E⏎"}`: `decide` gives the main session a question and a subagent a
    refusal;
  - `cd .. && cd .. && printf x > lefthook.yml # c` with `cwd` `/repo/a/b`: the same outcome as without `# c`.
  They do not go into `test/hooks/shell-comment-rows.ts`, because `test/hooks/shell-words-bash.test.ts` pins the
  length there. Test: `test/hooks/shell-comment.test.ts`
- **rolhek-leerpunten/AC-5** — Ctx: the fixed ctx from the measurement table, with `netwerkvormen`.
  - New behavior: `gh pr create --head chore/iets-uit-merge --title "fix: x" --body-file f.md` stays refused for the
    main session, now with the #736 text.
  - Regression, for the main session:
    - `git add test/scripts/pr-merge.test.ts`, `git add scripts/kit/pr-merge.mjs`,
      `git grep -n "pr:merge" -- docs/template/specs/templateregime.md` and `git branch --list 'chore/*'` pass;
    - `gh pr create --title "fix(merge): x" --body-file f.md` passes;
    - `gh pr merge 1` and `gh api -X PUT repos/o/r/pulls/1/merge` stay refused, without the #736 text. (`git merge
      main` is a message for the main session, not a refusal: the main session merges `origin/main` in the CI loop; measured
      in the build, so no row here.)
  Test: `test/hooks/role-gate-merge-word.test.ts`

PR 2, messages without widening (#962, #960, #958):

- **rolhek-leerpunten/AC-6** — `rails/hooks/lib/role-gate-context.mjs` fills `ctx.lokaleNetwerkvormen` with the local list
  from Goal. That list is the union of both files. A missing or unreadable file contributes nothing, and
  a pattern is missing only if it is in neither.
  - New behavior: on a refused network form the role gate compares the affected group of patterns from the anchor with the
    local list. If one is missing, the refusal ends with the #962 text, which names the missing patterns.
  - Ticket row: the anchor has `git commit *`, and the settings in `CLAUDE_PROJECT_DIR` miss it. Then
    `printf 'x' > msg.txt && git commit -F msg.txt` gives the #962 text with `git commit *`.
  - Regression:
    - `settings.json` has the pattern and `settings.local.json` is missing: no text;
    - all patterns of the group are in the local list: no text;
    - without `CLAUDE_PROJECT_DIR` `ctx.lokaleNetwerkvormen` is `undefined` and there is no text. With
      `CLAUDE_PROJECT_DIR` it is always an array, possibly empty;
    - the outcome stays a refusal in all cases.
  Test: `test/hooks/role-gate-network-form-context.test.ts`
- **rolhek-leerpunten/AC-7**
  - New behavior: `sessionStart(deps)` in `rails/hooks/lib/workflow.mjs` gets a new dep
    `deps.netwerkvormen = { anker, lokaal }`. `anker` is the list from the anchor, `lokaal` the local list from AC-6 or
    `undefined` without `CLAUDE_PROJECT_DIR`. If a pattern is missing locally, the output holds the session start text
    with the missing patterns. On `main` the test fails on `toContain`.
  - Ticket row: the session starts with `cwd` in a worktree, while the settings in `CLAUDE_PROJECT_DIR` miss a pattern of
    the anchor. The message appears.
  - Regression: with a complete local list, or without `CLAUDE_PROJECT_DIR`, there is no message.
  Test: `test/hooks/workflow-network-form-drift.test.ts`
- **rolhek-leerpunten/AC-8**
  - New behavior: if a network form is refused in a command with more than one segment (such as
    `printf 'x' > msg.txt && git add a.ts && git commit -F msg.txt`), the refusal holds "nothing of this command
    ran".
  - Regression: a bare `MISE_STATE_DIR=… git commit -F msg.txt` stays refused, without that text.
  Test: `test/hooks/role-gate-network-form.test.ts`
- **rolhek-leerpunten/AC-9**
  - New behavior: every refusal of `git cherry-pick`, `git apply`, `git format-patch` or `git merge` for the
    developer ends with the #960 takeover text, whatever the reason. That also applies to the own refusal of merge
    (`git merge is done by the main session`). Measured rows: `git cherry-pick abc1234`, `git apply p.patch` and `git merge feat/y`.
  - Regression:
    - tester, reviewer and the main session do not get the text for the same commands;
    - `git checkout abc1234 -- src/a.ts test/a.test.ts` passes, with `bestaand` `false` for `test/a.test.ts` (example);
    - counter row: `git checkout abc1234 -- test/bestaand.test.ts` with `bestaand` `true` stays refused, with "is an
      existing test";
    - `git checkout abc1234 -- .claude/settings.json` and `git checkout abc1234 -- lefthook.yml` (self-loading) stay
      refused;
    - `git format-patch -1 abc1234` passes.
  Test: `test/hooks/role-gate-developer.test.ts`
- **rolhek-leerpunten/AC-10**
  - New behavior: if `bestaand` gives `'zonder-origin'`, the refusal of an Edit by the developer on
    `test/x/nieuw.test.ts` (example) stays, with the #960 fetch text after it.
  - Regression:
    - with `bestaand` `false` (the file is on disk, is untracked and is not on the tip of the anchor or of
      `origin/main`) there is no "is an existing test";
    - with `bestaand` `true` the refusal stays, without the fetch text.
  Test: `test/hooks/role-gate-new-test.test.ts`
- **rolhek-leerpunten/AC-11** — New behavior. `.claude/agents/developer.md` says that tests and implementation go together in one
  commit: writing tests first is an order of work, not an order of commits. The file names
  `rolhek-leerpunten/AC-11` with it. Test: `test/hooks/agent-texts.test.ts`
- **rolhek-leerpunten/AC-12** — New behavior. `.claude/agents/tester.md` and `.claude/agents/developer.md` both name
  `R-TOOL-03` and `inKooi`, in the line that says that a corpus row runs only through a test file in the repo and `inKooi`,
  never through an own script outside the repo. This is a structure test on the R-id and the function name, not on the
  sentence (R-TEST-02). Test: `test/hooks/agent-texts.test.ts`

PR 3, dropped rows (#1347, ticket 43). "Base" is the commit from `vergelijkingsbasis(root)`: the merge-base with
`origin/main`, and on `main` the first parent. "Now" is the worktree. The functions live in `test/hooks/dropped-rows.ts`
(new). They get a stub with the final signature and an empty result first, so that every case under "Red" fails on an
`expect`. The synthetic cases are in `test/hooks/dropped-rows.test.ts`; the assertions on the real repo are in
`test/hooks/shell-reader-differential.test.ts`, which is a floor file already.

- **rolhek-leerpunten/AC-13** — The approval. `test/hooks/dropped-rows.json` is a list, `[]` at the start, of
  `{ corpus, row, reason }`. `corpus` is `BASISSEN`, `TOEGESTAAN`, `COMMENTAAR_RIJEN`, `PADCORPUS`, `HARD_CORE`,
  `ORDINARY`, or `guard.test.ts:` with any non-empty name after it (AC-16). `row` is the exact text of the command.
  - `newApprovals(base, now)` gives per `corpus` and `row` how many more entries the list has now than on the base, never
    below zero. So an approval works once: after landing it covers nothing, also not a row that comes back later.
    `reason` does not count, so rewording an old entry approves nothing.
  - An entry with another shape, an unknown corpus or an empty `reason`, and a list that is missing now, are red.
  - Red: a new entry counts 1, a second equal entry too; each wrong shape gives an error. Also tested: an entry on both
    sides counts 0, with another `reason` as well.
  Test: `test/hooks/dropped-rows.test.ts` and `test/hooks/shell-reader-differential.test.ts`
- **rolhek-leerpunten/AC-14** — No row vanishes from a corpus, neither whole nor by another context.
  - Two rows are the same when their text and every other field are equal, whatever the key order, without the fields that
    do not shape the ctx: `bron`, `regel`, `naam`, `reden`, `rol`, `rollen`, `uitkomst`, `na`, `tmp`, `achteraf`
    and `alsVeranderd`. A field that is added later counts by itself.
  - `vanishedRows(base, now, approvals)` counts per corpus how often each row occurs less than on the base, adds that up
    per text, and gives `{ corpus, row, dropped, approved }` where `dropped` is more than the new approvals for that corpus
    and text. On the real repo no corpus gives a finding.
  - Red: `git push --force` gone from `BASISSEN` (the hole of #1347: AC-1 no longer runs that row); one of
    two equal rows gone; the same text with other `bestanden` or without `gecommit`; a row moved from `BASISSEN` to
    `TOEGESTAAN`; two copies gone with one approval; an approval for another corpus.
  - No finding: another `bron`, `rol` or `uitkomst`, a new row, another order, a drop with its approval.
  Test: `test/hooks/dropped-rows.test.ts` and `test/hooks/shell-reader-differential.test.ts`
- **rolhek-leerpunten/AC-15** — In AC-1 and AC-2 each reader has its own config, and an approved text does not run.
  - The old reader gets `.claude/gates.json` of `origin/main`, read with its own `loadConfig`; the new reader that of the
    worktree. Reader and config come from one commit, so they always fit together.
  - A text with a new approval for one of the corpora of AC-13, except `guard.test.ts:`, is left out in every group. A dropped refusal often
    returns as a row in `TOEGESTAAN`, and there it would be weaker too.
  - Red, through the same functions as AC-1: with a worktree config without the path rules `rails/**` and
    `rails/hooks/**`, `tee rails/hooks/lib/x.mjs` goes from a refusal to a pass for the developer and from a question to a
    pass for the main session. With one config for both readers there is no finding, and with an approval neither.
  Test: `test/hooks/shell-reader-differential.test.ts`
- **rolhek-leerpunten/AC-16** — No row vanishes from `test/starter/guard.test.ts`. The file registers tests and cannot
  be imported, so `literalRows(source)` reads it with the TypeScript AST; the file itself does not change.
  - A row is a string literal, or a template literal without a substitution, directly in an array literal. Its corpus is
    `guard.test.ts:` plus the name of the nearest property or variable that holds the array (`no`, `yes`, `ask`), or
    `(unnamed)` for a list such as the one in `for (const c of […])`. `vanishedRows` compares base and now.
  - An approval for such a corpus leaves nothing out in AC-15: that is another engine.
  - Red: a row gone from `no`; a row moved from `no` to `yes`; a row gone from an unnamed list; a literal that became an
    expression; a source without any row. No finding: a comment, another order, a row moved between two lists `no`.
  Test: `test/hooks/dropped-rows.test.ts` and `test/hooks/shell-reader-differential.test.ts`
- **rolhek-leerpunten/AC-17** — An unreadable base is red, never a skip: an `expect` fails with the cause as its message.
  - A cause is: the `fout` of `vergelijkingsbasis`, with its hint `git fetch origin main`; a failing `git ls-tree` or
    `git show`, with the stderr of git; a corpus module that does not load, or an export that is no list.
  - A file that `git ls-tree` does not find is no cause but an empty side. Without a base commit (`basis` and `fout`
    both `null`, a first commit) there is nothing to compare.
  - The corpora of the base and of now load through the same step: the non-test `.ts` files of `test/hooks/` go to a
    temporary directory with the same layout, with the `.claude/settings.json` of the worktree on both sides
    (`test/hooks/network-forms-kit.ts` reads it relative to itself). So a corpus that starts to import a file from
    elsewhere is red in its own PR.
  - Red, with a synthetic git function: `ls-tree` fails; `show` fails; a module without the export; a directory that is no
    git repository. Also tested: an absent file gives an empty side without a cause.
  Test: `test/hooks/dropped-rows.test.ts`

## Edge cases

| Situation | Behaviour |
|---|---|
| `origin/main` equal to the worktree | AC-1 and AC-2 are trivially green. AC-3 proves that each comparer can fail: the strictness through a weaker decide wrapper, the word count through a weaker reader |
| A later widening that the owner decided makes a row in AC-1 less strict | One new line per row in `test/hooks/dropped-rows.json`, landed by the owner (AC-13, AC-15). This replaces "No exception list" for approved rows (ticket 43, D23). Without that line silently dropping or skipping a row may not happen; a missing key is a finding (AC-3). A row that is only in the test itself (#955) still changes there, with a reason (R-TEST-02) |
| Only the expected outcome or the role of a row changes (`uitkomst`, `rol`, `rollen`) | Not vanished (AC-14). A wrong outcome is red in the test of that corpus. A reader that is weakened along with it is a finding in AC-1, which runs every row for every role |
| The context of a row changes for a good reason | Counts as dropped: one line (AC-14) |
| A tightening moves a row out of `TOEGESTAAN` or `yes` | Also dropped: one line. The comparer does not know which direction is safe |
| The branch lags `main` | New rows on `main` give no finding: the base is the merge-base. A tightening on `main`, of the reader or of `.claude/gates.json`, can be a finding in AC-1: take in `main`. CI tests the PR merged with `main` and does not lag |
| `main` after the landing of an approved drop | The first parent has no such entry yet, so the approval still counts. From the next commit it covers nothing |
| An entry for a row that did not vanish and is not weaker | No effect, and used up after landing |
| An app from `pnpm app:init` | Keeps `test/hooks/` and `test/starter/guard.test.ts`, so everything holds there too. A template update brings its new lines along, and they count against the base of the app |
| An app without `test/starter/guard.test.ts`, or without it on the base | A file on neither side has nothing to compare: green. The PR that removes it is red until it also takes the AC-16 assertion out of the differential test |
| An app from `scripts/kit/starter-assemble.mjs` | Gets neither the corpora nor these tests (`.kit/starter.json`) |
| The session starts in a worktree itself | `CLAUDE_PROJECT_DIR` is that worktree and has the new settings: no text, no message |
| Both local settings files unreadable | The local list is empty, so every pattern of the group is missing (AC-6). The refusal stays |
| `git push -u origin HEAD` | Stays refused (network form, measured). No new form is added |
| A tester removes an existing test case, with approval in a merged spec (#688) | As now: a refusal with the route of rolhek-herstel/AC-3. The main session makes the change and gets the question |
| `bash <script>` by a subagent | Passes as now (R-ROLE-10, accepted risk). Only the review of the diff and the instruction from AC-12 cover it |

## Also affects

- `rails/hooks/lib/role-gate.mjs`, `rails/hooks/lib/shell.mjs`, `rails/hooks/lib/role-gate-context.mjs` and
  `rails/hooks/lib/workflow.mjs`: critical work (R-WORK-05). This spec PR is the decision PR. The main session builds
  after that with the owner's approval, and the owner merges each PR. A hook change only works after the merge and in the
  next session (R-ROLE-09).
- `.claude/agents/developer.md` and `.claude/agents/tester.md` (AC-11, AC-12): `voorReview`. The main session writes with
  the owner's approval.
- `docs/framework.md`: R-ROLE-11 gets `gh pr create --head <branch met merge>` as a false positive (PR 1).
- `docs/ENVIRONMENT.md`, "Grens van de sandbox": the drift from AC-6 and AC-7, with `CLAUDE_PROJECT_DIR` as the source (PR 2,
  R-WORK-15).
- #1347: `test/hooks/shell-reader-differential.test.ts` changes for AC-13 to AC-16 (assertions, config per reader, full
  rows in the message, the header comment about the exception list); no case goes away.
  `test/starter/guard.test.ts`, `rails/hooks/**` and `.claude/**` do not change.
- Existing tests stay green unchanged: `test/hooks/role-gate-attack-corpus.test.ts`,
  `test/hooks/role-gate-path-corpus-upfront.test.ts` (only `voorafCtx` may move to a shared helper file),
  `test/hooks/role-gate-test-approval-notice.test.ts` (rolhek-herstel/AC-3, the route for #688),
  `test/hooks/shell-words-bash.test.ts` and the existing cases in `test/hooks/shell-comment.test.ts`. The PR names a
  changed case with a reason (R-TEST-02).
- Risk work (trust boundary, safeguards): the tester writes the tests before the build (R-WORK-04) and a separate reviewer
  checks after the build.
- Steps for the owner themselves (the sandbox cannot write `.claude/settings.json`, `.claude/hooks/` and
  `.claude/skills/`):
  1. merge the decision PR, give approval for the build on protected paths, and merge the build PRs;
  2. after PR 2, update the `.claude/settings.json` of the main checkout to `main` (the direct fix of #962);
  3. trust `mise.toml` in every new worktree (`docs/operations/agent-doorloop.md`, "Starting new work").

  The build touches no file under `.claude/hooks/` or `.claude/skills/`. If it must after all, the build stops and asks
  the owner.
- Lesson evidence per PR (`## Leerpunt`, R-WORK-13, `scripts/kit/leerpunt-bewijs.mjs` (withdrawn)). Each evidence file is red on the
  merge base on an assertion, and green on the head.
  - `scripts/kit/leerpunt-bewijs.mjs` (withdrawn) copies only the evidence file itself to the base. An evidence file
    therefore imports only modules that already exist on the merge base. The shared helper file for the ctx builders may
    be imported only by `shell-reader-differential.test.ts`.
  - An evidence test calls an existing export with the signature that already exists on `main`, such as `sessionStart(deps)`
    and `decide(payload, ctx)`. Then it fails on the base on an `expect`, not on a throw.
  - PR 1:
    - #955: only `test/hooks/shell-reader-comparer.test.ts` (AC-3). `shell-reader-differential.test.ts` is no
      evidence file: on the base it would give a TypeError, and that counts as a load error.
    - #736: `test/hooks/role-gate-merge-word.test.ts`, red through the new text from AC-5.
  - PR 2:
    - #962: `test/hooks/workflow-network-form-drift.test.ts` (new), AC-7;
    - #960: `test/hooks/role-gate-developer.test.ts` (AC-9);
    - #958: `test/hooks/agent-texts.test.ts` (AC-12).
  - #688: the main session closes it as resolved (`gh issue close --reason completed`). First it posts a comment
    `opgelost:` that refers to `test/hooks/role-gate-test-approval-notice.test.ts` (rolhek-herstel/AC-3) and to the
    owner decision OV-1.

## Limits

What AC-13 to AC-17 do not see; the review of the diff and the landing by the owner remain for it.

- A `reason` that lies, and a row of the hard core of D23: the list accepts both, the owner judges. An approved text is
  left out for every role, wrapper and context in that PR, so its `reason` names the role that is given up.
- The four #955 rows in the differential test, `VORMEN` and `AANVAARD` are not compared with the base.
- The fields that only the replay in the cage uses (`na`, `tmp`, `achteraf`, `alsVeranderd`).
- In `test/starter/guard.test.ts`: an assertion outside a list, the role or environment a list runs with, a move between
  two lists with the same name, a loop that no longer runs its list, and a weaker verdict (no old against new).
- A PR that renames a corpus file or `test/starter/guard.test.ts` and its path in the comparison: the base has no such
  file, so nothing is compared. That PR changes the differential test, a floor file, so
  the owner lands it.
- Who lands: `test/**` is an owner path, so the owner lands every drop (agent-samenvoegen/AC-18). The other corpora,
  `test/starter/guard.test.ts` and the differential test are floor files too. When this was built a temporary exception still let
  an agent land a drop from `test/hooks/shell-comment-rows.ts` with its line, and edits to the new `dropped-rows` files; no
  extra guard was built for that week, and ticket 36 removed the exception.

## Out of scope

- A differential run of the starter guard (old against new `decide`): ticket 43 asks for the rows only.
- The third part of ticket 43 (#1171, failed git reads in `scripts/kit/check-docs.mjs`): its own change.
- A full bash parser or replacing `shell.mjs`.
- A rule in the role gate per program (`bash`, `sh`, `node` with a script); see OV-4 and R-ROLE-10.
- Allowing cherry-pick, apply or merge for a subagent (OV-5).
- Commits from the sandbox without the owner step from Also affects (OV-6).
- Recognising a test approval from a merged spec automatically (#688, OV-1): no anchor format and no ADR.
- Reading sandbox settings at user level (`~/.claude/settings.json`): that file is outside the repo.

## Test plan

After the merge of this decision PR two build PRs follow, PR 1 before PR 2. PR 3 came later, for #1347. The differential
test from PR 1 guards the changes to the role gate in PR 2, also on the network form path, because the fixed ctx holds
`netwerkvormen`.

- PR 1 (tightening): AC-1 to AC-5. Locally `pnpm test:unit`, `pnpm lint`, `pnpm typecheck` and `pnpm ratchet`. In CI:
  `gate:fast`.
- PR 2 (messages): AC-6 to AC-12, with the same checks. The PR holds the step for the owner from Also affects.
- PR 3 (dropped rows): AC-13 to AC-17, on this spec. Locally `pnpm test:unit`, `pnpm lint`, `pnpm typecheck`,
  `pnpm check:floor` and `pnpm ratchet`. Once by hand, without committing: remove one row from `PADCORPUS` and one from
  a `no` list in `test/starter/guard.test.ts`, see both reds, add the two lines and see green. The PR names the result.
- New behavior: the tester first runs the new assertion against `main` and names the failing `expect` in the PR. An
  import error or throw does not count as red.
- Regression: the PR names the regression rows per AC, without a red requirement.
- Corpus rows run only in the process through `decide`, or through `inKooi` (R-TOOL-03). Never with `bash <bestand>`.
