# External sweep, 25 December 2026 (ticket 31)

> **Report.** Nothing was installed, run or changed. The rule for an idea is D52 and plan §10: the lowest form that holds, and only with a problem
> seen in real work. The skills of F3 were already on `main`, so each idea is compared with their text at `a5cc972`.

## In short

Five ideas solve something that went wrong here. Three are a few lines of text, one is a throwaway script for stage G, and one is a list that a
command should make. None needs a plugin or a package.
Most of the rest is already in our skills, or answers a problem we have not had.

| # | Idea | Problem here | Lowest form | Who lands it | When |
|---|---|---|---|---|---|
| 1 | Break the new code once and see a test go red | Tests that stay green on broken code: five PRs | a step in `tdd` | main session (`ownSkills`) | after the owner's answer below, and after 2 |
| 2 | Prove that a trial task can be passed, and take its answer out of the copy | Eleven trial runs without a usable result in six PRs, about $6.60 | two lines in `gedragsbaseline.md` | owner | first, in its own PR: the trial of 1 uses it |
| 3 | List the rules of a text before you shorten or move it | A rule or a piece of text lost: two PRs | one line in `skill-sharpen` | owner | next change of that skill |
| 4 | Run the old and the new guard on the same commands and compare | Ways past a guard that green tests did not show: two PRs | a one-off script | with its ticket | stage G |
| 5 | List every test that reads a file before you change it | A forgotten existing test: three PRs and lesson #1318 | a script or an existing command, no more text | owner | first a find run of `skill-sharpen` |

Ideas 1, 2, 3 and 5 go through `skill-sharpen`, with a lesson and a trial. This report is not the yes for them.

**One decision for the owner.** Mutation testing was parked until "three retros name weak tests" (D39, tickets README). That point is reached. The advice is
idea 1 and no tool: see below. Decided the same day: yes, as a fixed step, and no tool. It went before idea 2; its
trial removed the answer from the copies by hand.

## The five ideas

### 1. Break the new code once and see a test go red

- **Source.** supermatt `tdd`, "Mutate before you finish"; Pocock `diagnosing-bugs`, which adds: check that the break really landed. Both MIT.
- **Problem.** Tests that stayed green while the code was broken, or proved less than they said: #1715, #1720, #1724, #1730, #1753. In #1730 a reader broke the
  code in 23 ways and found six that no test saw.
- **Today.** `tdd` asks for red before the code, and for a deliberate break only when a test is green at once. For a safety rule in
  agent text it already says to turn the rule around and see red (#1734, after four such tests in #1714). Code has no such step: a branch that was
  written later, without a failing test of its own, slips through. The reader `hollow-tests.md` looks for this, on ultra only and after the build.
- **Change.** After green: break each new condition or refusal once, see a test fail on its assertion, put it back. A break that only fails to compile proves
  nothing. One that stays green needs a test, or the code can go.
- **Limits.** All five PRs were ultra, where a review found the gaps. So the gain there is finding them earlier; that lite and full have the same
  problem is likely, not shown. On ultra the `tester` may not touch code, so this step belongs to whoever builds.
- **No tool.** A mutation tool is a dependency and a long run on every change. supermatt ships a shell script for it; for a few breaks per change it is not needed.
  Property-based tests stay where they are (#1653, after G).

### 2. Prove that a trial task can be passed, and take its answer out of the copy

- **Source.** Anthropic, "Demystifying evals for AI agents" (January 2026): give each task a known answer that passes, suspect the task first when every run
  fails, and start each run clean, because agents found answers in what earlier runs left behind. Idea only.
- **Problem.** Runs without a usable result: three in #1708 (the network blocked the pages it needed), two in #1712 and one in #1714 (wrong start state), two in
  #1734 (the agent found its own task in the copy), two in #1709 (an empty copy, a start state that did not fit) and one in #1722 (it stopped at the intake).
  Together about $6.60.
- **Today.** `docs/operations/gedragsbaseline.md` keeps the task file outside the copy, but the copy still holds `plugins/evals/` and the spec.
- **Change.** Two lines: remove `plugins/evals/`, the spec and the ticket of the skill from the copy and from its history (a copy without the old
  `.git`), except where the task needs that history, such as a merge conflict; and before the first run check by hand that the start state shows the problem and that the
  run can reach what it needs.

### 3. List the rules of a text before you shorten or move it

- **Source.** Compound Engineering, `skills/CODING_STANDARDS.md`, "Edits that move or shrink text" (MIT): every guard, limit and exception of the old text has its
  equal in the new one, because shortened rules drift into absolutes.
- **Problem.** #1734: a rule was dropped while merging agent texts, and two readers and the security review passed it; the last code review saw it. #1731: the end
  of a spec was cut off by accident.
- **Today.** Ticket 77 did this by hand ("no check is lost, shown line by line"). `skill-sharpen` step 5 asks for shorter text and does not ask for this.
- **Change.** One line there: list the rules of the old text, and say per rule where it stands now or why it goes. Stage G shortens many texts, so before G.

### 4. Run the old and the new guard on the same commands and compare

- **Source.** Anthropic, "Migrating our Messages API to Rust" (November 2026): old and new ran on the same requests and only the differences were looked at. Idea only.
- **Problem.** Stage G replaces two guards by one engine. `guard-test-strength.md` found 256 and 46 refusals that could vanish
  unseen; tests now cover those, but it lists parts it could not show. The reviews of #1742 and #1751 each
  found a way past a guard that more than 11,000 green tests did not show.
- **Change.** In the ticket for that engine: a throwaway script gives both guards the same commands, from the attack tests and made-up variants, and prints every
  different verdict. We store no real commands, and that stays so.
- **Limits.** Being equal is not being right: #1743 saw that a list of today's verdicts also records today's gaps. Anthropic saw the same: an agent found
  the cheapest way to equal output. So compare with what the real program does too, as #1742 concluded.

### 5. List every test that reads a file before you change it

- **Source.** Ponytail, "Before you write": list every place the change must reach, callers, tests and fixtures included (MIT).
- **Problem.** The list of existing tests that change was not complete in #1705, #1739 and #1753; lesson #1318 describes the same.
- **Today.** The skill `spec` already asks for this search, twice. The reader `hollow-tests.md` looks for a forgotten test, on ultra only and after the build.
  It still goes wrong, so one more sentence will not help.
- **Change.** Something that makes the list. `CLAUDE.md` has a `git grep` for it, and `feiten.mjs where` shows who uses a file. First find out why those did not
  catch the three cases; that is work for a find run of `skill-sharpen`.

## Already in our skills

| Idea | Source | Where we have it |
|---|---|---|
| Look for the same mistake elsewhere once the cause is proven | supermatt `diagnosing-bugs` (new) | `debug` step 4 |
| Date a handover and warn that it may be out of date | Pocock `handoff` (new) | `handoff`, first line of the form |
| Say which evidence is missing; no claim without both runs | supermatt `pr` (new); Superpowers `verification-before-completion` | `deliver`, "Proof" |
| Never remove uncommitted files while cleaning up | Superpowers 7.1.0 | `deliver`, "Stop and ask" |
| Look up every fact before the questions end | Pocock `grilling` (new) | `intake`, "Facts and questions" |
| Old form next to the new one for a wide change | supermatt `to-tickets` | `plan`, "Cut" |
| A write or a call that is sent twice | supermatt `STATE-CONTRACTS.md` (new) | `new-route`, `new-integration` |
| A finding needs a concrete case; doubt becomes a question | Ponytail `ponytail-review` | `reviewer`, "Finding or question" |
| A lesson in its cheapest form: test, rule, then text | Compound Engineering `ce-compound` | `skill-sharpen` step 4 |
| Agree on what "done" means before the build | Anthropic, "Harness design" (March 2026) | the brief, reviewed before the build |

## Not now

| Idea | Source | Why not | Look again when |
|---|---|---|---|
| Ponytail as a way of working | Ponytail 5 | Lapsed with D52. Its numbers (53 % less code, 26 % lower cost) are its own | ticket 28 finds a reason |
| `ponytail-audit` on one folder | Ponytail 5 | Rebuilt since our plan named it: it now looks for bugs first and bloat last | the choice of one-off checks around G |
| Try a mass change by hand on one example, then compare the script with it | supermatt `MECHANICAL-SWEEPS.md` | One case here (#1423), in the translation work | G or H changes many files with a script |
| Take a stand-in's behaviour from a real answer | Pocock `tdd`, "mock drift" | Not seen here; we hardly use stand-ins | the first real integration |
| Watch a PR for hours, or repair CI with a fixed number of tries | supermatt `babysit-pr`, `recover-ci` | `deliver` has the loop and its stop rules. The hanging jobs come from Node 26.15.0 and need its update | not planned |
| A separate check by hand in the running app | supermatt `qa` | Browser tests against the real stack do this; no missed fault shows a need | a fault that e2e could not see |
| Remove needless comments | supermatt `improve-comments` | No problem seen | not planned |
| A factory of agents on triggers; a docs site; a spec built by parallel agents | Pocock `software-factory`, `perfect-docs`, `implement-spec` | No problem of ours, and parallel work on the same files gave conflicts (#1709) | not planned |
| Retune all skills for a new model | Compound Engineering `ce-retune` | Needs measurement rounds; D52 ended those | not planned |
| A code graph | graphify 0.9.133 | Three releases since our run of 23 December used 0.9.130. The reasons in `graphify-run.md` stand | not planned |

## Admission check

Nothing here is proposed for installation, so no full check was needed. For the two that a reader might want to install:

- **Ponytail** (MIT): fails. It adds text at the start of every session and at every prompt through hooks.
- **graphify** (Apache-2.0): was run once under D20 and not adopted. Python with a stored graph that has to be kept up to date.

## What was read

| Source | Licence | Read at | Since our pin |
|---|---|---|---|
| `svyatov/supermatt` | MIT | `64f7e0e` (0.25.2, 4 December) | 23 commits; 13 of the paths we borrow from changed |
| `mattpocock/skills` | MIT | `688f28b` (23 December) | 4 of 4 paths changed; `resolving-merge-conflicts` is gone |
| `obra/superpowers` | MIT | `522986d` (7.1.0) | nothing |
| `hex/claude-council`, `dtsong/agentic-council`, `sheitabrk/backend-design` | MIT, Apache-2.0, MIT | our pins | nothing |
| `DietrichGebert/ponytail` | MIT | `c018488` (after 5.4.0) | no pin |
| `safishamsi/graphify` | Apache-2.0 | `9306010` (0.9.133), changelog only | no pin |
| `EveryInc/compound-engineering-plugin` (new) | MIT | `015871f` | no pin |
| Anthropic engineering posts on evals, long-running apps, the Rust migration, source control and memory; the Claude Code changelog from 2.1.347 | articles | 25 December, as a summary by a small model | not applicable |

- **The pins in `plugins/sources.json` stay.** Moving them is decided at a kit release (ticket 89). In the changed paths only idea 1 asks for a change of a skill, and
  its two sources are partly on the list: `tdd` names supermatt, not Pocock.
- **The weekly check of ticket 89 has not run yet.** Its first run is due on Tuesday 29 December; it will report the same changes. This report can serve as the judgement.
- **Not read in full:** Compound Engineering beyond four skills and its standards, and the long reference files of supermatt. The collections
  `shanraisshan/claude-code-best-practice` and `DenisSergeevitch/agents-best-practices` were only opened: no problem of ours pointed there.
  A list of popular new skills (StackPicks, December) gave only star counts, so nothing from it was followed.
