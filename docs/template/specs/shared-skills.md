---
status: approved
namespace: shared-skills
---

# Shared skills: one file for template and starter

## Goal

A skill that template and starter both use is one file, so an improvement is made in one place. What differs per repository stands in one repo file that
the skill reads. `intake` moves first (ticket 74 part 1, `docs/plans/backlog/skills-plugin.md` §2). Ultra: the text holds rules about rights and landing.

## Roles and who sees what

n/a — no user roles; who loads `intake` stays as in the spec intake.

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no API route.

## Integration

n/a — no external call.

## Copy the shape of

- `.kit/starter.json`: a `trees` entry, such as the one for `test/ui`; `scripts/kit/starter-assemble.mjs` needs no change.
- `test/rails/intake-skill.test.ts`: `section()` and `prose()`, to read a heading without the code fences.

## Reuse and UX

Reused: the manifest, `plan()` and `manifestFiles()` of the assembly, class `kit` for `.claude/**`. No new script, dependency or screen.

**Shared skill**: a folder `.claude/skills/<name>/` that is a `trees` entry of the manifest. It has no copy under `starter/`.
Changed by deliver/AC-12: a detail file that differs per repository is in `exclude` of that entry and has its own under `starter/`; the `SKILL.md` never.
**Repo file**: `.claude/repo.md`. The template has its own; that of the app is `starter/.claude/repo.md`, which lands at the same path.

### The form of a shared skill (binding)

- The first line under the title: "Read `.claude/repo.md`, the repo file, first, together with your other first reads: it says what holds in this repository." The path is a link to
  `../../repo.md`.

- No inline command (`!` before a code span), no facts line and no `allowed-tools`. In an untrusted folder an inline command does not run, so a read is needed there anyway,
  and one that fails stops the whole skill, for example in a subfolder. The link is relative to the folder of the skill, so it holds from every folder.
- It points to a heading as `"<Heading>" in the repo file`, in exactly that form, so a test can find it.
- `intake` stays within its 5120 bytes (intake/AC-1).
- It names no rule id, no framework chapter, no `facts.mjs`, and no path, `pnpm` script, script file or skill that only one of the two repositories has.

### The repo file (binding)

The same `## ` headings in the same order in both, by topic and never by skill. A heading exists only when a shared skill points to it. At most 2048 bytes
each, because every shared skill loads it whole. Rule ids and `facts.mjs` only in that of the template. The line that reads an app's addition to a skill
(spec app-extensions) stands above the first heading of the starter's file, once, not in every skill. What only a build step needs goes in the golden path of each repository (spec build-skills).

| Heading | Template | Starter |
|---|---|---|
| `## Facts` | Run `node scripts/kit/facts.mjs specs`: the open specs; the same command with other words prints what exists | Look in `docs/specs/`; `node scripts/kit/code-map.mjs <word>` finds code; the files that hold what exists |
| `## Core` (skill `new-component`) | `src/core` is open: what every app needs goes there and the owner lands it (R-REPO-03); a change to CSRF gets the tests of R-TEST-05 | `src/core` is closed: register, never edit; something missing or wrong there: stop and tell the owner |
| `## Routes` | Framework §8. Minimum: `node scripts/kit/facts.mjs route <file>…` plus the risk list of R-WORK-04. Way down: R-WORK-03 | "Routes" in `AGENTS.md`. Minimum: what that list asks, in doubt the higher. Way down: the exception under "Ultra" there |
| `## Stop rules` | R-WORK-20 and "Stop and ask" in `CLAUDE.md`, also for the exception of the CI loop | "Working agreements" in `AGENTS.md`, "Stop and ask" in `CLAUDE.kit.md` |
| `## Tests` | framework §8, R-TEST-01 and R-TEST-02, the commands per kind of test, how code and text are read | "Tests" and "Routes" in `AGENTS.md`, the commands per kind of test |
| `## Pull request` | The body file of the skill `deliver`. The plan card goes at the end of `## In plain words`, in a `text` block: elsewhere its route line makes `pnpm pr:merge` refuse. The route followed is the `Route:` line under `## What and why` | No PR template: the plan card is a section of its own in the PR body file, and the PR states the route |
| `## Issues` | No command: a write to GitHub goes only through a kit script (ADR 0120); the list of the skill `plan` goes in a file | The `gh api` command that files one issue, title and body from files, without a label, and the read-only search for an open one |
| `## Landing` | R-REPO-01 | "Merging" in `CLAUDE.kit.md` |
| `## Red CI` (skill `debug`) | `pnpm pr:log <nr>`; refused or not complete: the rows for red jobs on `docs/operations/recipes.md` | No script: the check runs of the commit, then the log of the red job through `gh api` in a file, read around `##[error]` |
| `## Conflicts` (skill `merge-conflicts`) | "Conflicts with `main`" on `docs/operations/recipes.md`: the forms, a path the sandbox cannot write, the lockfile and the schema files | "Merge conflicts" in `docs/golden-path.md`: the same forms, and where the guard asks or refuses |

### Where the text of `intake` goes (binding; what is not here is equal today and stays)

| Template today | Starter today | Shared skill | Repo file |
|---|---|---|---|
| `allowed-tools` for `facts.mjs`; "Facts now" with `facts.mjs specs` | nothing | the first line above; in `## Facts and questions`: `Look up what repo, ticket or docs can answer ("Facts" in the repo file); never ask it.` | Facts |
| provisional route "(framework §8)" | "("Routes" in `AGENTS.md`)" | `("Routes" in the repo file)` | Routes |
| final route: `facts.mjs route` on the files you expect, plus the risk list of R-WORK-04 | from "Routes", on the files you expect; in doubt the higher | `First the final route, on the files you expect ("Routes" in the repo file).` | Routes |
| never below the minimum; way down (R-WORK-03), in doubt the minimum | never below what that list asks; one exception, in doubt the higher | the template's text without the id | Routes |
| a stop rule applies (R-WORK-20) | a stop rule applies | `("Stop rules" in the repo file)` | Stop rules |
| never the right to land (R-REPO-01) | never the right to land | `("Landing" in the repo file)` | Landing |
| unattended, a route below the minimum and no way down: take the minimum | lower than "Routes" allows: take the right one | the template's text | — |
| card in the PR body file of `deliver`, under `### Plan card` at the end of `## In plain words`, in a `text` block, with the reason | in the PR body file, under `### Plan card`, in a `text` block | in the PR body file, in English, under `### Plan card`, in a `text` block; `"Pull request" in the repo file` says where | Pull request |
| raise the `Route:` line under `## What and why` | raise the route in the PR | raise the route in the PR | Pull request |

## Acceptance criteria

"Shared skill" is read from the manifest, never from a list in the test; the set holds at least `intake`, so an empty set is red.

- **shared-skills/AC-1** — In `plan()` of the assembly every file of a shared skill is in `copy`, has class `kit` and is the target of no overlay, so the starter gets the source
  unchanged. `starter/.claude/repo.md` is an overlay to `.claude/repo.md` with class `kit`. Test: `test/rails/shared-skills.test.ts`
- **shared-skills/AC-2** — No shared skill and not `starter/.claude/repo.md` matches `/feiten\.mjs/`, `/\bR-[A-Z]+-\d+/` or `/\bframework §/i`. Hits today in the source, all to go:
  `.claude/skills/intake/SKILL.md:4`, `:13`, `:21`, `:57`, `:82`, `:85`. Allowed: `.claude/repo.md`, and an ADR or decision number. Test: `test/rails/shared-skills.test.ts`
- **shared-skills/AC-3** — Every path in a code span of a shared skill (with a `/`, without a space or a `<placeholder>`) exists in the template and in the
  paths of `plan()`. Test: `test/rails/shared-skills.test.ts`
- **shared-skills/AC-8** — In a shared skill every `pnpm <script>` exists in `package.json` and in `starter/package.json`, every script file after `node` exists in the template and in
  the paths of `plan()`, and no code span is the name of a skill that only one of the two has. Hit today: `.claude/skills/intake/SKILL.md:94` (`opleveren`, `pnpm pr:merge` exists in both).
  Fences count too. Test: `test/rails/shared-skills.test.ts`
- **shared-skills/AC-4** — In every shared skill the first non-empty line under the `# ` title has a link that resolves from the folder of the skill to `.claude/repo.md`, and the word `Read`.
  The skill has no `allowed-tools` and no inline command (`` /!`/ ``, or a line that opens a fence with three backticks and `!`). Hits today: `.claude/skills/intake/SKILL.md:4` and `:13`. Test: `test/rails/shared-skills.test.ts`
- **shared-skills/AC-5** — Both repo files have the same `## ` headings in the same order, those are exactly the headings that the shared skills point to, each has text
  under it, and each file is at most 2048 bytes. Test: `test/rails/shared-skills.test.ts`
- **shared-skills/AC-6** — The skill names that stand in both `.claude/skills/` and `starter/.claude/skills/` are exactly `spec`: it stays two files.
  Test: `test/rails/shared-skills.test.ts`
- **shared-skills/AC-7** — `recipeRoleGateViolations()` reports a command in `.claude/repo.md` that the role gate refuses (`git push -u origin HEAD`), as it does in a `SKILL.md`: commands
  that move from a skill to the repo file stay in this check. Test: `test/rails/shared-skills.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| An untrusted folder, a subfolder or another tool | the same: the agent reads the repo file through the link | n/a |
| The facts in the template | the agent runs `facts.mjs specs` itself, after reading the repo file; today it is shown at once in a trusted folder | n/a |
| A skill that only one repository has | stays where it is, with its facts line; no repo file needed | n/a |

## Also affects

- **Deleted:** `starter/.claude/skills/intake/` (withdrawn). **New:** `.claude/repo.md`, `starter/.claude/repo.md`, a `trees` entry `.claude/skills/intake`.
- **Existing tests (R-TEST-02, by the main session, reason in the PR):** `test/rails/intake-skill.test.ts` reads one skill and the two repo files (spec intake, AC-1 to AC-8);
  `test/hooks/agents.test.ts:92` asks the facts line only of a skill that is not shared; for a shared one AC-4 holds instead.
- **Rights:** `intake` loses its `allowed-tools` and gets nothing back. `facts.mjs` stays allowed in `.claude/settings.json:136` and `:137`.
  The main session edits the skill with Edit, after the owner's approval. The Bash sandbox shields `.claude/skills/`, not `.claude/repo.md` (`docs/ENVIRONMENT.md:190`): the repo file only
  points to the rules on landing and stopping, which stay where they are, and its path stays with the owner.
- **Recipe check:** `INSTRUCTIONS` in `scripts/kit/recipe-role-gate.mjs:21` gets `.claude/repo.md` (AC-7), and the file list in the spec agent-recepten ("The check", point 1) with it.
- **Tests that list the skill files:** `test/docs/github-route-replaced-docs.test.ts:44`, `test/docs/github-route-reply-docs.test.ts:78` and `test/rails/docs-code-block-role-gate.test.ts:90` get
  `.claude/repo.md` in their list, so text that moves there stays checked (main session, only wider).
- **Plan:** the first box of ticket 74 and `docs/plans/backlog/skills-plugin.md` §2 say "adapter file"; they get the word "repo file".
- **Paths:** `.claude/repo.md` and `starter/.claude/repo.md` are owner paths already (`**/.*/**`), and `pr:merge` refuses `.claude/`. No change in `.claude/gates.json` or `.kit/floor.json`.
- **Budget:** a skill in the manifest no longer counts as factory (budget-per-pr/AC-1), and that is no shrinkage (AC-2 there); `.claude/repo.md` does count. The PR needs a `Factory-growth:` line.
- **Reading path:** `pnpm reading-path` counts no `intake` and no repo file; its scenarios do not change.
- **Docs:** `docs/how-it-works.md` (words "shared skill" and "repo file" next to "skill"); `docs/operations/maintaining-skills.md`, a short part "Adding a shared skill": move the file, add
  the `trees` entry, delete the starter copy, put what differs under a topic heading in both repo files; `starter/CLAUDE.md` names `.claude/repo.md` under "Skills". A changelog fragment.
- **Checks:** `pnpm ratchet`, `check:budget`, the starter tests in `test/scripts/`.

## Out of scope

- The trial recipe with ADR 0107, size rows and credit (ticket 74, later PRs); moving `spec`.
- An app's own additions to a skill or to the repo file (spec app-extensions): both are class `kit`, so an update replaces them.
- Any change in what `intake` asks, shows or allows, except the facts line, `allowed-tools` (Edge cases, Rights) and the facts pointer that is new for the starter.

## Test plan

- The `tester` writes `test/rails/shared-skills.test.ts` first; the main session changes the two existing tests.
- The reviewer checks the table "Where the text of `intake` goes" against both old files on `origin/main`.
- Assemble the starter in a temporary folder and compare its `intake` with the source; the output goes in the PR.
- One fresh session in the template and one in the assembled starter, each with a small request: the repo file is read before the first question or card, and the card is right.
- The skill `security-review` runs next to the reviewer (R-WORK-04).

## Open questions

None.
