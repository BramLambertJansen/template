---
status: approved
namespace: retro
template: mini
---

# Retro block from script numbers

## Goal

One local command, `node scripts/kit/retro.mjs [--branch <name>]`, prints the `## Retro` block of a PR (tokens per role
and model with their cost at list price, role-gate refusals, retries and CI rounds of one branch) from script output instead of memory, and step 8 of
the CI loop in `opleveren` uses it (framework-refactor D28, §4 step 2; ticket
`docs/plans/backlog/framework-refactor-tickets/06-retro-from-scripts.md`, built on spec `frictie` and spec
`tokens-per-model`; ticket 07 builds on it).

## Roles and who sees what

n/a — a local kit script for the main session and the owner; no app users. It reads the metrics files under
`<git common dir>/agent-meting` (or `METING_DIR`) and the Claude Code transcripts, and writes nothing. The only external
call is the existing `gh run list` of `pnpm meting`, made inside `scripts/kit/meting.mjs`.

## Routes and error codes

| Method | Path | Permission | Error codes |
|---|---|---|---|

n/a — no routes.

## Copy the shape of

n/a — no app code, so no path from `docs/gouden-pad.md` applies. The script follows the kit scripts it builds on:

- `scripts/kit/frictie.mjs` — a pure function over the metrics directory for one branch, a separate text function, the
  option parsing (`--branch`, `--help`, one stderr line and exit 1 on a usage error) and `frictieTekst` as the friction
  part of the block
- `scripts/kit/meting-tokens.mjs` — `collect`, `report` and the per-model table of spec `tokens-per-model`
- `scripts/kit/meting.mjs` — the session windows and the `gh run list` call behind `ci-rondes` of `pnpm meting --branch`

## Acceptance criteria

Definitions.

- A **branch session** is a session that `pnpm meting --branch <branch>` shows: a session id `s` with at least one line
  that `scripts/kit/meting.mjs` reads (its `parse`; `Refusal` and `Schaduw` lines are skipped there) with `b` equal to
  the branch. Its **window** is the one `pnpm meting` uses for `ci-rondes`: from the first `t` of its lines on the branch
  to the last `t` plus 60 minutes.
- The **tokens** are those of the whole branch sessions: the main transcript `<transcripts>/<s>.jsonl` and its subagent
  transcripts `<transcripts>/<s>/subagents/agent-*.jsonl`, counted as `pnpm meting:tokens` counts them (one shared `seen`
  set, so a resumed session that copies history adds nothing). A session therefore also counts the work it did before
  the branch existed (a cloud session explores on `detached` first) and, locally, the work it did on another branch; the
  help text says so (owner decision 19 December 2026: whole sessions).
- The **CI rounds** are the gh runs of the branch (`gh run list --branch`, as `pnpm meting`) whose `createdAt` falls in
  at least one window, counted as one round per head SHA, also when windows overlap: one push starts several workflow
  runs (owner decision 21 December 2026, `docs/operations/token-baseline.md`; until then each run counted). A run without
  a head SHA is its own round. As in `pnpm meting`, a branch session without any time makes the CI rounds `unknown`, and
  a run without a valid `createdAt` does not count.

Criteria.

- **retro/AC-1** — `scripts/kit/meting.mjs` exports `sessieVensters(dir, branch)` (the branch sessions with their window,
  as a Map in code-unit order of the session id) and `ghRuns(env)` (per branch its runs with their `createdAt` time and head SHA,
  or null on a gh error, timeout or invalid output; `ghCi` uses it too). `collect(dir, sessions)` in `scripts/kit/meting-tokens.mjs` takes an
  optional set of session ids and then counts only the transcripts in `dir` whose name is such an id plus `.jsonl` (a
  filter over the existing file list) and their `subagents/`; without the set it counts every transcript as today.
  `retro({ metingDir, transcriptDir, branch, runs })` in `scripts/kit/retro.mjs` returns the branch sessions, the
  report of `collect` over them, the friction record of `frictie(metingDir, branch)` and the CI rounds. Given one metrics
  file with, in this line order, session `s1` only on the branch, `S9` on the branch and on another branch, `s3` only on
  another branch, `s4` on the branch without a transcript and `s5` with only a `Refusal` line on the branch, and
  transcripts for `s1`, `S9` (repeating one message id of `s1`), `s3` and `s5`, plus a reviewer subagent of `s1`, then the
  sessions are `S9`, `s1`, `s4` in that order (code-unit order; first-seen order and `localeCompare` both give `s1`
  first), the tokens hold `s1`, `S9` and the reviewer subagent, the repeated id counts once, and nothing of `s3` or `s5`
  counts. Test: `test/scripts/retro.test.ts`
- **retro/AC-2** — Given an injected `runs` and two branch sessions with distinct times whose windows overlap, a run
  inside the overlap counts once, a run inside only one window counts once, and a run outside every window does not count
  (expected 2); three runs of one head SHA over two windows are one round, and each run without a head SHA is one; for one
  session the number equals `ci-rondes` of `pnpm meting --branch` (both use `ciRondes` of `scripts/kit/meting.mjs`); given `runs` returning null, then `unknown`; given no branch session, then `unknown`. Test:
  `test/scripts/retro.test.ts`
- **retro/AC-3** — `retroTekst(result, branch)` prints exactly this block, in this order (Test: `test/scripts/retro.test.ts`):

  ````text
  ## Retro

  From `node scripts/kit/retro.mjs --branch <branch>`: local measurement data, <n> sessions on the branch (whole sessions with their subagents).

  Tokens per role and model:

  | Role | Model | Calls | Input+create | Cache read | Output |
  |---|---|---|---|---|---|
  <one row per role and model>

  Cost per model in dollars, at list price of <date> (<source>):

  | Role | Model | Input | Cache write | Cache read | Output | Total |
  |---|---|---|---|---|---|---|
  <one row per role and model, then the row of all>

  Total tokens <total>; cost <cost>

  CI rounds: <n or unknown> (gh runs of the branch in the session windows, one round per head SHA)

  Signals: <a> of <n> non-zero lines answered, <o> as a circumvention, summed over <stops> reviewer stops; <withoutPackage> stops without a package

  ```text
  <frictieTekst(friction, branch), without its last newline>
  ```
  ````

  The `Signals:` line comes from signal-answers/AC-8 (changed by that spec).

  The table rows, their order (roles in the order of the role table of `report`, cache read descending; models in the
  `perModel` order) and the number format are those of the `Tokens per model:` table of `pnpm meting:tokens`, through
  the shared exported functions `modelTable(data)` (header, separator and rows) and `mega(n)` in
  `scripts/kit/meting-tokens.mjs`, which `render` also uses. The cost line, table and `<cost>` are those of `pnpm meting:tokens` (spec `tokens-per-model`,
  "Cost at list price"), through `costHeading()`, `costTable(data)` and `costText(data)` of `scripts/kit/token-cost.mjs`. `<total>` is
  `mega(total.tokens)`. The fixture of AC-1 makes both orders checkable: the reviewer
  subagent has more cache read than main, so the reviewer rows come first (first-seen order and `localeCompare` both give
  main first), and it has two models where `calls` descending disagrees with name order and with first-seen order
  (`model-z` with two calls before `model-a` with one, and the `model-a` call first in the transcript). Without a branch
  session (run with transcripts present, so `collect` gets an empty set, never no set): `0 sessions`, only the two table
  headers, `Total tokens 0.00M; cost $0.00 at list price`,
  `CI rounds: unknown`, the all-zero `Signals:` line and the single friction header line. The block shows the cost since the owner
  decision of 23 December 2026, which replaces the one of 18 December 2026 (no cost in dollars). Test: `test/scripts/retro.test.ts`
- **retro/AC-4** — The command parses as `frictie.mjs`: `--branch <name>` picks the branch (an empty value or one that
  starts with `-` is a usage error), otherwise the current branch (`branch(repoRoot(cwd))` of
  `rails/hooks/lib/meting.mjs`); `--transcripts <dir>` picks the transcript directory with the same value rule, otherwise
  `defaultDirectory(repoRoot(cwd) ?? cwd)` of `meting-tokens.mjs`; the metrics directory is `opslagmap(cwd, env)` (so
  `METING_DIR` works; null gives zero sessions and exit 0); the CI rounds use `ghRuns(process.env)` (so `METING_GH`
  works). A metrics variable set under both its Dutch and English name exits 1 with the error of `omgevingFouten`, as
  `pnpm meting` does. `--help` prints a short explanation: what each number is; that whole branch sessions count (also
  work before the branch and on other branches); that a session started in another checkout has its transcripts under
  another project directory and then adds no tokens; that the refusals are role-gate refusals and candidates only
  candidates; and that the block goes under `## Retro` in the PR description. An unknown option, or `--branch` or
  `--transcripts` without a valid value, exits 1 with one line on stderr. A run in a child process with `METING_DIR`,
  `--transcripts` and a fake `METING_GH` prints the block of AC-3. A static test on the source of `retro.mjs` finds no
  import of `node:child_process`, `node:net`, `node:http`, `node:https` or `node:dns` and no `fetch(`. Test:
  `test/scripts/retro.test.ts`
- **retro/AC-5** — `scripts/kit/meting.mjs` runs its command only as the entry point (`import.meta.main`; both the
  `dutchArgs()` call and `main` move under the guard), so importing it prints nothing and calls no `gh`: a child process that only imports it, with a fake `METING_GH` that writes a log
  file, prints nothing and leaves no log file. Its existing tests stay unchanged and green. Test:
  `test/scripts/retro.test.ts`
- **retro/AC-6** — Step 8 of the CI loop in `.claude/skills/opleveren/SKILL.md` names
  `node scripts/kit/retro.mjs --branch <branch>` and says its output goes under `## Retro` in the PR description;
  `docs/operations/agent-doorloop.md` ("Metingen lezen") names the command, what it reads and that whole branch sessions
  count. Test: `test/scripts/retro.test.ts`
- **retro/AC-7** — Events without a session id do not count as a measurement (lesson #1622). The hooks write them to
  `onbekend.jsonl`; Claude Code always gives a session id, so they come from a test or a call by hand. `sessionFiles(dir)`
  in `scripts/kit/metrics-files.mjs` leaves that file out, and `retro.mjs`, `frictie.mjs` and `meting.mjs` read only what it
  returns: with such events next to the fixture of AC-1 the result is the same as without them, and `pnpm meting` shows
  no session for them. `isMeasured(dir)` is false for a missing directory and for one that holds only that file; the
  review package then gives `unknown (no measurement data)` (signals/AC-9). Test: `test/scripts/retro.test.ts`,
  `test/scripts/metrics-files.test.ts`
- **retro/AC-8** — A test run leaves the real metrics directory alone. The global setup `test/setup/tmp-root.ts` points
  `METING_DIR` into the temporary directory of the run (and removes `METRICS_DIR`), so a hook that a test starts writes
  there. Its teardown fails the run and names the files when a file in `<git common dir>/agent-meting` whose name is no
  session UUID is new or has grown; the files of live sessions may grow during a run. Known limit: a test that writes under
  a UUID is not seen, and a write from another worktree without this setup, or from a hook called by hand, during the run
  also fails it (the directory is shared). Test: `test/setup/metrics-watch.test.ts`

Edge cases (covered by the ACs above):

| Situation | Behaviour |
|---|---|
| No metrics directory, or no line on the branch | 0 sessions, empty tables, `CI rounds: unknown`, an all-zero `Signals:` line, friction header only, exit 0 |
| A session with only `Refusal` lines on the branch | no branch session (as in `pnpm meting`); its refusals still count in the friction part |
| A branch session without a transcript file | counted in the sessions, adds no tokens |
| No transcript directory | as a directory without transcripts: no tokens, exit 0 |
| `gh` missing, failing or slow | `CI rounds: unknown`, as in `pnpm meting` |

Out of scope: a `pnpm` script (that would change
`package.json`); review rounds, CI red and lead time (they stay in `pnpm meting --pr-tabel`, which step 8 keeps); a total
per model over all roles (spec `tokens-per-model` OV-2); filtering transcript lines by `gitBranch` (owner decision
19 December 2026: whole sessions); the Dutch word `frictie` in the existing friction header; changing the ticket file.

## Reuse and UX

n/a — no UI; the output form is fixed in AC-3.

## Data changes (with grants)

n/a — no database; reads the local metrics log and transcripts only.

## Also affects

- `scripts/kit/meting-tokens.mjs` (`collect` with an optional session set, exported `modelTable` and `mega`, header
  comment); `scripts/kit/meting.mjs` (`sessieVensters`, `ghRuns`, `ciRondes`, the `import.meta.main` guard).
- Cost (23 December 2026): `scripts/kit/token-cost.mjs`, `HELP` of `scripts/kit/retro.mjs` and the exact blocks in
  `test/scripts/retro.test.ts`. Step 8 of `opleveren` lists the parts of the block without the cost; that text stays, it needs
  no other step.
- `.kit/parser-keywords.json` for every Dutch parser literal `retro.mjs` compares (such as `onbekend`).
- `.claude/skills/opleveren/SKILL.md` step 8 (skill path: the main session edits it with Edit with the owner's approval,
  given 19 December 2026; the owner lands the PR). Adding `Bash(node scripts/kit/retro.mjs *)` to the skill's
  `allowed-tools` widens a permission; auto mode refused that edit, so it is a follow-up for the owner, not part of this
  spec (without it, step 8 asks before it runs the command).
- `docs/operations/agent-doorloop.md`, "Metingen lezen"; a changelog fragment in `docs/template-changelog.d/`.

## Open questions

- **OV-1 ✅ decided** — Token scope: whole branch sessions, not transcript lines filtered on `gitBranch` (owner,
  19 December 2026).
- **OV-2 ✅ decided** — CI rounds over several sessions: one round per head SHA with a run in any session window (owner,
  21 December 2026; replaces "each run once" of 19 December 2026).
- **OV-3** — Name: `retro.mjs` (English, R-CODE-10) next to `frictie.mjs`. Recommendation: `retro.mjs`; the word is the
  same in both languages and matches the `## Retro` heading.
