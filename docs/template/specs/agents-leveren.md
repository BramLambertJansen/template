---
status: approved
namespace: agents-leveren
---

# Agents always deliver, and cheaply (takeover plan wave 1)

## Goal

Every subagent run delivers a report within a fixed budget, the workflow reads valid front matter, the developer loads the
right skill, the reviewer gets its input in one file, and `pnpm metrics` shows refusals, runs and tool calls per role
(tokens per role follow in a decision PR of their own, OV-2), so that the goals from §8 of the takeover plan become measurable (roadmap
"Overnameplan golf 1"; lessons #792, #676, #664).

## Roles and who sees what

- **Main session:** builds each point in its own PR (R-REPO-05) and runs `node scripts/kit/review-package.mjs` before every review
  (point 1d). It passes the path from the output in the task for the reviewer.
- **Developer and tester:** no longer get the Agent tool or `mcp__*` (point 1c). The developer loads the skill from
  the router per step (point 1b).
- **Reviewer:** reads the review package instead of separate `git log`/`git diff` calls. It reports after at most 25
  tool calls (point 1c), and checks this spec in spec mode before the build of PR-1.
- **Architect:** writes the spec or ADR file after at most 15 tool calls, first as a skeleton (point 1c).
- **Docs:** gets no Agent tool (OV-3).
- **Owner:** approves every PR. Every PR touches a protected path, see Also affects. The merge of PR-1 is the decision on
  this spec (ADR 0046).
- **`pnpm metrics`:** everyone who can read the metrics files. They hold only counts, never prompt or answer text.

## Order

One spec, five PRs, each with one topic (R-REPO-05). The spec goes along in PR-1 (ADR 0062). A following PR removes `(nieuw)`
from the ACs it builds. PR-5 set `status: gebouwd` (ADR 0095; since ADR 0104 built follows from the AC coverage). Point 1a was built and merged in #850 before this spec
(owner 2026-11-19); the ACs of PR-2 describe what is there, the tests for AC-7 and AC-8 come in PR-3.

| PR | Point | ACs |
|---|---|---|
| PR-1 | Metrics per role (plan §8: "in de eerste PR van golf 1") | AC-1 to AC-4 |
| PR-2 (#850, merged) | 1a: front matter and drift in the agents | AC-5 to AC-8 |
| PR-3 | 1b: skill router in the developer, plus the tests of AC-7 and AC-8 | AC-7 to AC-10 |
| PR-4 | 1c: budget, skeleton first, no nested Agent tool or `mcp__*` | AC-11 to AC-13 |
| PR-5 | 1d: review package | AC-14 to AC-18 |

The points do not depend on each other. The order puts the metrics first, so that the baseline and every following PR are
counted with the same measure (OV-6).

## Data changes (with grants)

n/a — no table or grant.

## Routes and error codes

n/a — no API route or error code.

## Integration

n/a — no external service.

## Copy the shape of

- `rails/hooks/lib/metrics.mjs` — `regel()` and `agentKey()`: store only counts and fixed keys. `tc` follows that
  rule.
- `scripts/kit/metrics.mjs` — `parse()`, `weigeringen()`, `tel()`, `prTable()` and `prTableText()`. `parse()` and the typedef
  `Regel` now also pass on `a` and `tc`; `a` is free text and goes only into Maps and `object()`, like the other keys;
  `tc` is valid on the reading side only as an integer ≥ 0 (old or hand-made metrics files). The counts per role
  come next to `refusalsPerKey`.
- `test/rails/metrics-overview.test.ts` — fixtures as `.jsonl` in a temporary `METRICS_DIR`, checked with `toMatchObject`.
- `test/hooks/agents.test.ts` — read the front matter of all agents and skills with `readdirSync`; since #850 also `yamlErrors()`.
- `scripts/kit/reading-path.mjs` — `baseOf`: the base as `git merge-base origin/main HEAD`, git via `execFileSync` without a shell.

## Reuse and UX

No UI. Reuse: `storageDir`, `regel` and `sleutel` from `rails/hooks/lib/metrics.mjs`, and `overview`, `prTable` and
`weigeringen` from `scripts/kit/metrics.mjs`. `.claude/hooks/metrics.mjs` (the shim) and the hook registration in
`.claude/settings.json` stay unchanged. The metrics hook already receives `PostToolUse` for every tool.

Texts, verbatim (historical quotes of PR-1 to PR-5; only the heading names follow the English agent files):

**Point 1a** (built in #850; the texts there are the source)

- The messages of the front matter test are in `yamlErrors()` in `test/hooks/agents.test.ts`.
- `.claude/agents/architect.md:3` and `.claude/agents/docs.md:3` (withdrawn): the same `description`, in double quotes.
- `.claude/agents/tester.md`, the line `- Hook:` (was point 4, spec shared-agents): what the SubagentStop hook does run (typecheck, lint, Vitest on changed
  `*.test.ts(x)`) and does not (integration, pgTAP, e2e).
- `.claude/agents/architect.md` point 6 refers to step 6 of the skill `spec`; since spec shared-agents `new-integration` stands in step 2 and
  `facts.mjs koppelingen` in the line `- Integration:`.
- `.claude/agents/docs.md` (withdrawn) refers to `schrijfrecht.docs` in `.claude/gates.json` instead of the path list.

**Point 1b**

`.claude/agents/developer.md` gets the heading `## Which skill you load` with this introduction and table; since spec shared-agents it stands after the steps, with a shorter introduction. Spec build-skills gives these
skills English names.

`Load the skill before the step. Without the Skill tool you read .claude/skills/<name>/SKILL.md and run the facts line in it yourself.`

| Step | Skill |
|---|---|
| migration, policy or grants | `migratie` |
| API route, contract, permission or error code | `nieuw-route` |
| new page or route in the frontend | `nieuw-scherm` |
| new component or variant | `nieuw-component` |
| integration with an external service | `nieuwe-koppeling` |
| adopting a design, house style or theme | `ontwerp-overnemen` |

Point 5 ("Rules from AGENTS.md: …") becomes `5. Never push, merge or rebase; the main session does that.`

**Point 1c**

- `.claude/agents/reviewer.md`, directly after the first paragraph:
  `Budget: rapport na hooguit 25 toolcalls, eerst als skelet; is het op, lever en noem wat niet getoetst is.`
  Short, because `reviewer.md` stays within 3900 bytes (`test/rails/review-checklists.test.ts`, review-checklists AC-3); for that,
  three duplicates are dropped from `reviewer.md`: "eerste review volledig, daarna het verschil" (it is in the way of working of
  `docs/operations/review-checklists.md`), the list `| head`, `| wc` and `git -C` (the role gate allows them and names them in
  its refusal messages, `READER_MESSAGE` and `WORKTREE_MESSAGE` in `rails/hooks/lib/role-gate.mjs`) and "Geen stijl." in the
  spec review mode. The closing part under `## Bevindingen` stays in `## Report`. PR-5 puts "Geen stijl." back (a
  spec review is about prose, which no lint covers) and in exchange removes the code reference to `uxScreenshot` from the
  UX mode (the main session passes the paths of the screenshots, spec `ontwerp-overnemen`).
- `.claude/agents/architect.md`, directly after the first paragraph:
  `Budget: schrijf het spec- of ADR-bestand na hooguit 15 toolcalls, eerst als skelet (frontmatter en de koppen uit het sjabloon), en vul het daarna in. Lees alleen wat de opdracht raakt.`
- Front matter of developer, tester and docs: `disallowedTools: Agent, mcp__*`.

**Point 1d**

- Output on stdout on success: one line, the path of the package relative to the repo root.
- The headings of the package are in AC-15.
- Messages on stderr, with exit code 1, except the last (exit code 0):
  - `reviewpakket: invalid ref <waarde>`
  - `reviewpakket: <waarde> is no ancestor of HEAD; give the last reviewed commit`
  - `reviewpakket: no commits in <range>`
  - `reviewpakket: the working tree has uncommitted changes; they are not in the package`
- `.claude/agents/reviewer.md` step 1: ``bekijk het reviewpakket (anders `git diff origin/main...HEAD`)`` instead of
  ``bekijk `git diff origin/main...HEAD` ``; short, because `reviewer.md` stays within 3900 bytes.

**Metrics**

- Text output per session and per branch, below the line with `weigeringen`, only if there is something to count:
  - `  weigeringen per rol: <rol> <n>, <rol> <n>`, descending by count and then by name;
  - `  subagents: <rol> <runs> runs, <toolcalls> toolcalls; <rol> …`, descending by runs and then by name, with
    `(<n> without a count)` after a role if there are such runs.
- In `--pr-tabel` two rows are added, after `Weigeringen (bovengrens)`: `Weigeringen per rol` (value
  `<rol> <n> · <rol> <n>` in the same order, or `0`) and `Subagents per rol` (value `<rol> <runs> runs, <toolcalls> toolcalls · …`
  in the same order as the text line, or `0` without runs).
- JSON: `refusalsPerRole` (object role → count) and `subagentsPerRole` (object role → `{ runs, toolcalls, withoutCount }`)
  are per session and per branch, next to `refusalsPerKey`, and under `prTable`. Without refusals or runs the
  value is `{}`.
- A run: `PostToolUse` or `PostToolUseFailure` with a key that `agentKey` makes (tool `Agent`, or `Task`, the older
  name of the same tool); the role is the part after `agent `, without a subagent type `onbekend`.
- Without a count: a run without `tc`. `toolcalls` is the sum of the
  present `tc`; a run without `tc` does not count as zero, only in `withoutCount`.
- In `HELP`, added to the count definitions:
  - `weigeringen per rol: the same refusals, by the role (a) of the refused event; without a role: onbekend.`
  - `subagents per rol: PostToolUse and PostToolUseFailure of Agent (or Task), by subagent type; tool calls from totalToolUseCount of the tool_response; if that is missing (a run in the background, an error), then without a count, no zero.`

## Acceptance criteria

**PR-1: metrics per role**

- **agents-leveren/AC-1** — Given a `PostToolUse` payload with `tool_name` `Agent`, `tool_input.subagent_type`
  `reviewer` and a `tool_response` with `totalToolUseCount: 17`, `totalTokens: 1234` and text fields, when `regel()`
  processes it, then the record has `k: 'agent reviewer'` and `tc: 17`, and no other field from `tool_response` (no tokens either).
  If `totalToolUseCount` is not an integer ≥ 0 or is missing (a start in the background), `tc` is missing. Another
  tool or another event never gets `tc`. Test: `test/hooks/metrics-per-role.test.ts`
- **agents-leveren/AC-2** — Given metrics files with a `PermissionDenied` from `reviewer`, a `PreToolUse` without a Post from
  `reviewer`, a `PreToolUse` and a `PermissionDenied` with the same `id` from `hoofdsessie` (together one refusal) and a
  `PermissionDenied` without `a`, when `pnpm metrics --json` runs, then `refusalsPerRole` of that session and of that
  branch is `{ reviewer: 2, hoofdsessie: 1, onbekend: 1 }`. The text output contains
  `  weigeringen per rol: reviewer 2, hoofdsessie 1, onbekend 1`. Without refusals that line is missing.
  Test: `test/rails/metrics-per-role.test.ts`
- **agents-leveren/AC-3** — Given two `PostToolUse` records of `agent reviewer` (`tc` 20 and 28), one
  `PostToolUseFailure` of `agent reviewer` without `tc`, one `PostToolUse` of `agent developer` with `tc` 30 and one
  `PreToolUse` of `agent developer`, when `pnpm metrics --json` runs, then `subagentsPerRole` of that session and of that
  branch is `{ reviewer: { runs: 3, toolcalls: 48, withoutCount: 1 }, developer: { runs: 1, toolcalls: 30, withoutCount: 0 } }`.
  The text output contains `  subagents: reviewer 3 runs, 48 toolcalls (1 without a count); developer 1 runs, 30 toolcalls`.
  A `PreToolUse` of a subagent does not count as a run. Test: `test/rails/metrics-per-role.test.ts`
- **agents-leveren/AC-4** — Given the metrics files from AC-2 and AC-3 on one branch, when
  `pnpm metrics --pr-tabel --branch <naam>` runs, then after `| Weigeringen (bovengrens) | … |` follow the rows
  `| Weigeringen per rol | reviewer 2 · hoofdsessie 1 · onbekend 1 |` and
  `| Subagents per rol | reviewer 3 runs, 48 toolcalls · developer 1 runs, 30 toolcalls |`. With `--json`, `prTable` has the
  fields `refusalsPerRole` and `subagentsPerRole`. Without refusals or runs the value of that row is `0`.
  Test: `test/rails/metrics-per-role.test.ts`

**PR-2: point 1a** (built in #850; the tests for AC-7 and AC-8 come in PR-3)

- **agents-leveren/AC-5** — Given a front matter fixture with an unquoted value that contains `: ` or ` #`, a value that
  starts with a YAML indicator or a quote that does not close, when `yamlErrors()` reads it, then it gives one
  message per line with `<pad>:<regel>`. The same value in double quotes gives no message. PR-3 puts `agents-leveren/AC-5` and
  `agents-leveren/AC-6` in the test names (only the name; R-TEST-02, reason: AC coverage).
  Test: `test/hooks/agents.test.ts`
- **agents-leveren/AC-6** — Given every `.claude/agents/*.md` and every `.claude/skills/*/SKILL.md`, when `yamlErrors()`
  runs on them, then there is no message. Before #850 the test was red on `.claude/agents/architect.md:3` and
  `.claude/agents/docs.md:3` (withdrawn). Test: `test/hooks/agents.test.ts`
- **agents-leveren/AC-7** — Given `.claude/agents/tester.md`, when `subagentStop` from `rails/hooks/lib/workflow.mjs`
  runs with `agent_type` `tester` and a stubbed `deps` whose `changed()` returns `a.test.ts`, `b.test.tsx`, `c.int.test.ts` and
  `e2e/d.spec.ts` (example), then the vitest call gets only `a.test.ts` and `b.test.tsx`, and the line `- Hook:` of `tester.md` names
  `*.int.test.ts` as not run. Test: `test/hooks/agent-texts.test.ts`
- **agents-leveren/AC-8** — Given `.claude/agents/architect.md`, when the test reads it, then
  point 6 of the architect refers to `.claude/skills/spec/SKILL.md`, without the list with `check:migrations`.
  The part on the docs agent went with that agent (spec shared-agents).
  `koppeling-agentlaag/AC-13` stays green without a change to its test.
  Test: `test/hooks/agent-texts.test.ts`

**PR-3: point 1b**

- **agents-leveren/AC-9** — Given `.claude/agents/developer.md`, when the test reads it, then under
  `## Which skill you load` there is a table row for every skill in `.claude/skills/` except `spec`, `opleveren` and
  `security-review`. Every skill name in that table exists as a folder in `.claude/skills/`. A new skill folder that is not in the table
  and not among those three exceptions makes the test red. Test: `test/hooks/developer-skillrouter.test.ts`
- **agents-leveren/AC-10** — Given `.claude/agents/developer.md`, when the test reads it, then it does not contain
  `Regels uit AGENTS.md`, `Rules from AGENTS.md`, `geen casts`, `no casts` or `eslint-disable`, and point 5 names `push`, `merge` and `main session` (R-TEST-02:
  structure, not a whole sentence).
  Test: `test/hooks/developer-skillrouter.test.ts`

**PR-4: point 1c**

- **agents-leveren/AC-11** — Given every `.claude/agents/*.md`, when the test reads the front matter, then every role has
  either a `tools` list without `Agent`, `Task` and without anything that starts with `mcp__`, or a `disallowedTools` list with both
  `Agent` and `mcp__*`. On the current `main` the test fails for developer (neither), tester and docs (no `Agent`).
  Test: `test/hooks/agent-budget.test.ts`
- **agents-leveren/AC-12** — Given `.claude/agents/reviewer.md`, when the test reads it, then before the first
  numbered step there is a paragraph that starts with `Budget:` and names `50 tool calls`, `skeleton` and `not checked`, and its own section `## Report`
  names `## Bevindingen` (a mention elsewhere does not count). The test looks at that structure, not at the whole sentence
  (R-TEST-02). Test: `test/hooks/agent-budget.test.ts`
- **agents-leveren/AC-13** — Given `.claude/agents/architect.md`, when the test reads it, then before the first
  numbered step there is a paragraph that starts with `Budget:` and names `15 tool calls`, `skeleton` and `template` (R-TEST-02: structure, not a whole
  sentence). Test: `test/hooks/agent-budget.test.ts`

**PR-5: point 1d**

- **agents-leveren/AC-14** — Given a temporary git repo with `origin/main` and two commits on a branch `feat/x`, when
  `node scripts/kit/review-package.mjs` runs there, then the exit code is 0. Stdout is one line
  `.reviewpakket/feat-x-<sha7>.md`, that file exists, and nothing outside `.reviewpakket/` has changed (`git status --porcelain`
  is empty if `.reviewpakket/` is ignored). Test: `test/scripts/review-package.test.ts`
- **agents-leveren/AC-15** — Given the same repo, with in the diff a changed `docs/template/specs/a.md` (example), a changed
  `src/a.ts` (example) and a changed `pnpm-lock.yaml`, when the package is made, then the headings are in this order:
  `# Review package feat/x @ <sha7>`, the line `Base: <sha7 van de merge-base>`, `## Spec`, `## Route` (spec `minimum-route`), `## Signals` (spec `signals`), `## Log`, `## Stat` and `## Diff`.
  Under `## Spec` is `docs/template/specs/a.md`, without a spec in the diff the line `no spec in the diff`, with `--spec <pad>`
  that path. `## Log` equals `git log --oneline <basis>..HEAD` and `## Stat` equals `git diff --stat <basis>..HEAD`. `## Diff`
  contains the diff of `src/a.ts` (example) and not that of `pnpm-lock.yaml`, but does contain the line
  `Left out (generated, listed in Stat): pnpm-lock.yaml`. Test: `test/scripts/review-package.test.ts`
- **agents-leveren/AC-16** — Given the same repo with a third commit (the fix), when
  `node scripts/kit/review-package.mjs --sinds <sha van commit 2>` runs, then the file is called
  `.reviewpakket/feat-x-<sha7>-fix-<sha7 van commit 2>.md`. The second line is `Fixdiff since: <sha7 van commit 2>`, and Log,
  Stat and Diff contain only commit 3. Test: `test/scripts/review-package.test.ts`
- **agents-leveren/AC-17** — Given the same repo, when the script runs with `--basis '-x'`, with `--basis 'a;b'`, with
  `--sinds <sha die geen voorouder van HEAD is>` or on a branch without commits after the base, then the exit code is 1, the
  matching message from Reuse and UX is on stderr and no file is created. An uncommitted change gives the
  warning on stderr, exit code 0 and a package without that change. Test: `test/scripts/review-package.test.ts`
- **agents-leveren/AC-18** — Given `.gitignore` and `.claude/agents/reviewer.md`, when the test reads them, then
  `.gitignore` ignores the folder `.reviewpakket/` (`git check-ignore` on a file in it succeeds), and step 1 of the reviewer names the
  `reviewpakket` (R-TEST-02: structure, not a whole sentence). Test: `test/scripts/review-package.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Old metrics record without `a` | role `onbekend` (AC-2) | n/a |
| `tool_response` without `totalToolUseCount` (a start in the background, an error, another Claude Code version) | no `tc`; the run counts as `withoutCount`, not as zero (AC-1, AC-3). The real cost of background runs only follows with the SubagentStop route (OV-2) | n/a |
| `totalTokens` in `tool_response` | not stored: counts only the last request of the subagent, not the run (OV-2) | n/a |
| Agent call without a valid `subagent_type` | key `agent`, role `onbekend` (existing `agentKey`) | n/a |
| `tool_response` with prompt or answer text | never stored; only the integer `tc` (AC-1) | n/a |
| Front matter in valid YAML outside the subset (e.g. a block scalar `>`) | refused; the subset is deliberately stricter than YAML (AC-5, OV-1) | n/a |
| New skill without a role for the developer | red until it is in the router or in the exceptions (AC-9) | n/a |
| Reviewer has not seen everything after 50 tool calls | delivers the report with what was not checked; the main session decides on a follow-up round | n/a |
| Review package on a branch with generated files (`db/schema.snapshot.sql`, `pnpm-lock.yaml`, `.github/CODEOWNERS`) | only in Stat, with the line `Weggelaten …` (AC-15, OV-5) | n/a |
| `--sinds` with a sha that is already on `main` | valid as an ancestor of HEAD; the package then also contains commits by others. The main session gives the last reviewed commit | n/a |
| Branch name with `/` | `-` in the file name, `/` in the heading (AC-14, AC-15) | n/a |
| Detached HEAD | branch part `detached` in file name and heading | n/a |

## Also affects

**Protected paths per PR** (levels from `.claude/gates.json` → `paden`; `facts.mjs pad` did not run in this sandbox)

| PR | Path | Write | Decision |
|---|---|---|---|
| PR-1 | `rails/hooks/lib/metrics.mjs`, `scripts/kit/metrics.mjs` | `voorReview` | — |
| PR-1 | `docs/operations/agent-walkthrough.md` ("Reading measurements") | — | owner |
| PR-1 | `docs/template/specs/agents-leveren.md` | `gate` | owner |
| PR-2 (#850), PR-3, PR-4 | `.claude/agents/*.md` | `voorReview` | owner (`**/.*/**`) |
| PR-5 | `scripts/kit/review-package.mjs` (new) | `voorReview` | — |
| PR-5 | `.gitignore` | — | owner (`**/.*`) |
| PR-5 | `.claude/agents/reviewer.md` | `voorReview` | owner |
| PR-5 | `docs/operations/agent-walkthrough.md` (review package in the run-through) | — | owner |
| all | `test/**` | `gate` | — |

Not touched: `.claude/settings.json`, `.claude/hooks/**`, `.claude/skills/**`, `.claude/gates.json`, `package.json` and
`pnpm-lock.yaml`. The SubagentStop route for tokens (OV-2) touches `.claude/settings.json` (`altijdVragen`) and is therefore a
decision PR of its own outside this spec.

**Existing tests that PR-1 changes** (R-TEST-02; reason: this spec adds rows and JSON fields to `pnpm metrics`)

- `test/rails/metrics-without-external-review.test.ts`: the text output of `--pr-tabel` gets rows 6 and 7
  (`Weigeringen per rol`, `Subagents per rol`) and `prTable` in `--json` the fields `refusalsPerRole` and `subagentsPerRole`;
  the test names "precies de vijf" become "precies de zeven". The absence of the external review service stays checked.
- `test/rails/metrics-volume.test.ts` (meting-volume AC-3): the expected session JSON gets `refusalsPerRole` and
  `subagentsPerRole`; the existing counts stay the same.
- Any other test that pins the full output of `pnpm metrics` verbatim gets the same addition with this reason.

**Checks and metrics**

- No migration, route, permission, policy or resource: not `check:migrations`, `check:secdef`, `test:db` or
  `test/security/resources.ts`.
- `pnpm reading-path`: `.claude/agents/architect.md` is in the scenario for full work, `.claude/agents/developer.md` in
  `lichte-fix` (`scripts/kit/reading-path.mjs`). PR-3 and PR-4 report the change in bytes in the PR (PR-2: #850).
- `koppeling-agentlaag/AC-13` (`test/rails/integration-agent-layer.test.ts`) pins `new-integration` and
  `facts.mjs koppelingen` in `architect.md`. The new point 6 line keeps those words (AC-8).
- `test/hooks/agents.test.ts`: #850 added the describe block with `yamlErrors()` (AC-5, AC-6). PR-3 and PR-4 leave the
  file unchanged: `disallowedTools` keeps `mcp__*`.
- `docs/template-changelog.md`: one line per PR that affects an app (agents, metrics, review package). An app has nothing to do.

**The plan checked against the repo** (basis of this spec: worktree on 2026-11-19)

1. The `SubagentStop` matcher is at `.claude/settings.json:176`, not at `:174`; `:174` is the `Stop` hook. The matcher
   `developer|tester|reviewer` indeed does not cover architect and docs (wave 2).
2. The metrics store already records the role per event (`a`, `rails/hooks/lib/metrics.mjs:133`). For refusals per role
   a count in `scripts/kit/metrics.mjs` is therefore needed (with `a` through `parse()`), and it also works on existing metrics files.
   The store records tokens and tool calls nowhere. The metrics hook is not on `SubagentStop`.
3. The unquoted `description` in `architect.md:3` and `docs.md:3` is correct. The other three agents and all nine skills parse
   with the rules of AC-5.
4. `developer.md` has no `disallowedTools` and therefore also has `mcp__*`. Tester and docs exclude `mcp__*`, but have the
   Agent tool. The role gate does not refuse subagent MCP entirely, only tools outside `mcpLezen` (`decideMcp` in
   `rails/hooks/lib/role-gate.mjs`). The comment in `test/hooks/agents.test.ts:46` says more than the role gate does.
5. `developer.md` names no skill (correct). The "kopie van AGENTS.md" is point 5 of `developer.md`.
6. `tester.md:14` says the hook checks the tests; `testerStop` (`rails/hooks/lib/workflow.mjs:185`) runs only
   changed `*.test.ts(x)`, without `*.int.test.ts` and e2e (matches the plan).
7. Reviewer and architect already have `maxTurns: 40`. A turn is not a tool call, so the budget is a new, separate limit.
8. `pnpm-lock.yaml` contains no YAML parser; a strict parse with a library requires a new dependency (OV-1).

## Out of scope

- The status contract, the SubagentStop matcher for architect and docs, and the review report as a schema (wave 2).
- Hook enforcement of the budget, and a lower `maxTurns` (OV-7).
- Tokens per role: via a `SubagentStop` hook that sums the transcript of the subagent, in a decision PR of its own
  (`.claude/settings.json`, OV-2).
- Tokens of the main session. The baseline counts those by hand, as in #664.
- `pnpm metrics --trend` per role.
- The target figures from §8 as a check: they are measurements over ten PRs, not behaviour (ADR 0100).

## Test plan

- Unit, new: `test/hooks/metrics-per-role.test.ts` (new), `test/rails/metrics-per-role.test.ts` (new),
  `test/hooks/agent-texts.test.ts` (new), `test/hooks/developer-skillrouter.test.ts` (new),
  `test/hooks/agent-budget.test.ts` (new) and `test/scripts/review-package.test.ts` (new; a temporary git repo, no
  mock of git). `test/hooks/agents.test.ts` has tested AC-5 and AC-6 since #850.
- AC-11 shows in its PR that the test is red on the base (`main`) and green after the change; for AC-6 #850 did that.
- Per PR: `pnpm ratchet` (ac-toets, check-docs), `pnpm gate:fast` and `pnpm test:unit` green.
- Baseline, in the description of PR-1 after the build: `pnpm metrics --trend`, `pnpm metrics --pr-tabel` for the last ten
  merged branches for which metrics data exist, refusals per role from the existing metrics files, and the manual token count
  from #664 (277k of 634k for the reviewer).
- Payload (OV-2, 2026-11-19): the Claude Code hooks documentation names, in `tool_response` of the Agent tool,
  `totalToolUseCount`, `totalTokens`, `totalDurationMs` and `usage`; `totalTokens` and `usage` cover only the last
  request, and a start in the background gives no totals. The PR names the Claude Code version; the real field name shows in
  the first metrics records after the merge (a foreground run without `tc` is then a signal).
- After wave 1: the goals from §8 of the plan over the next ten PRs (0 runs without a report, reviewer refusals < 25 %,
  < 120k tokens per review, once the SubagentStop route from OV-2 exists). This is a measurement in a PR description or lesson, not an AC.

## Open questions

- **OV-1 ✅ decided** (owner 2026-11-19: the recommendation; built in #850 as `yamlErrors()` in
  `test/hooks/agents.test.ts`) — Front matter test: an own strict subset, or the `yaml` library
  as a devDependency (threshold A2: ADR, approval, `package.json` and `pnpm-lock.yaml`). Recommendation: the own subset. It catches
  the real defect, needs no dependency and is stricter than YAML. The latter is no burden for five agents and nine skills.
- **OV-2 ✅ decided** (owner 2026-11-19: split) — Source of tokens and tool calls: the `tool_response` of `PostToolUse`
  on the Agent tool (only `rails/hooks/lib/metrics.mjs`), or `SubagentStop` with a sum from the transcript
  (`.claude/settings.json`, `altijdVragen`). The payload check showed that `totalTokens` counts only the last request and
  that a start in the background has no totals. Decision: PR-1 measures refusals, runs and tool calls per role from
  `PostToolUse`; tokens per role follow via `SubagentStop` and the transcript in a decision PR of its own.
- **OV-3 ✅ decided** (owner 2026-11-19: the recommendation) — No Agent tool: only for the builders (developer, tester), as the plan says, or for all five roles.
  Recommendation: all five. Architect and reviewer already do not have it. Only the main session starts subagents, and a nested
  docs run is just as invisible to the metrics.
- **OV-4 ✅ decided** (owner 2026-11-19: the recommendation) — Location of the review package: `.reviewpakket/` in the worktree (ignored by git), or
  `<git common dir>/reviewpakket/` like the metrics. Recommendation: in the worktree. The reviewer then reads within its worktree
  with Read, without a permission request for a path outside it.
- **OV-5 ✅ decided** (owner 2026-11-19: the recommendation) — Generated files in the package: leave them out of `## Diff` (only in Stat), or include them fully.
  Recommendation: leave out (`db/schema.snapshot.sql`, `pnpm-lock.yaml`, `.github/CODEOWNERS`). Their source is already in the diff, and
  only that way does the goal of < 120k tokens come within reach.
- **OV-6 ✅ decided** (owner 2026-11-19: the recommendation) — Metrics as a separate PR-1, or "in de eerste PR van golf 1 mee" (plan §8) together with 1a. Recommendation: a separate PR-1.
  R-REPO-05 requires one topic per PR, and the roadmap says "elk punt een eigen PR".
- **OV-7 ✅ decided** (owner 2026-11-19: the recommendation) — Enforcement of the budget: only instruction plus metrics (`tc` per role, AC-3), or already now a hook that blocks after 25 or 15
  tool calls. Recommendation: only instruction plus metrics. #792 achieved 3 out of 3 with only the rule. A hook follows
  only if the goal is not met after ten PRs (wave 4c: shadow mode first).
- **OV-8 ✅ decided** (owner 2026-11-19: the recommendation) — Skill router: the developer loads a skill with the Skill tool, or reads the SKILL.md file. Whether a subagent has the
  Skill tool, this sandbox could not determine. Recommendation: the text from Reuse and UX, which covers both.
