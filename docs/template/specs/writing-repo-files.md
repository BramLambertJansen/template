---
status: approved
namespace: writing-repo-files
---

# Writing files in the repo

Issue #1638. In PR #1631 the main session let a node script in `$TMPDIR` change a phrase in `.claude/gates.json`. The role gate saw only `node <script>`, so the question that Edit gives on that path never reached the owner.

## Goal

The main session knows from `CLAUDE.md` how it changes files in the repo, so that no question or refusal of the role gate is lost because a script does the writing.

## Roles and who sees what

| Who | What changes |
|---|---|
| main session | follows the new item; it may use its own script only as the item says |
| subagents | no new right: only the main session gets the form with a script; for the developer point 7 of `.claude/agents/developer.md` stays (no other way to write after a refusal) |
| owner | gets the question again on every path where Edit asks; approves this PR |

The role gate, `.claude/settings.json` and every right in them stay as they are. No ADR: the main session may already write everywhere (R-ROLE-01), and R-ROLE-10 (0091) already accepts that the role gate does not see an own script. The item gives no new write access; it says when a script may be the tool and keeps it away from every file with a question.

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no route.

## Integration

n/a — no external service.

## Text of `CLAUDE.md`

Both changes stand under "Sandbox and role gate".

**1.** The item that starts with "Text for a commit or PR via" gets one sentence at its end:

```text
A script that writes in the repo: the next item.
```

**2.** Directly after it, and directly before the item that starts with "The Bash sandbox cannot write", comes one new item:

```text
- Change the content of a repo file with Edit or Write, or with the existing command that generates it (a kit command, `pnpm` for the lockfile). The role gate does not see what your own script writes, so its question, refusal or notice never comes. For one mechanical change over many files the main session may use its own script in `$TMPDIR` on files from `git ls-files` in the repo root, never on a file where Edit asks or is refused: a path with `altijdVragen`, outside the template also `voorReview` (`node scripts/kit/facts.mjs pad <path>`, one path per call, spelled as there), a path in an `Edit` rule of `.claude/settings.json` (a name without a folder counts in every folder), and among others ADRs, specs, migrations, generated files, `test/rails/fixtures/**`, `test/setup/**`, `.env*`, `.git/**` and `.claude/**`. The script removes or skips no test. Then read `git diff HEAD` and name the script, the gate paths and the changed tests in the PR. In doubt: Edit.
```

The item states the principle (never where Edit asks or is refused) and then examples: "among others" keeps it true when the role gate gets another refusal. ADRs and specs are out as a whole, because some status changes in them are refused. Deleting, moving and restoring are no change of content: `git mv`, `git rm` and `git checkout … -- <path>` stay as the docs prescribe them. `sed -i` keeps its own question (`ask` in `.claude/settings.json`).

## Copy the shape of

- `test/rails/sharper-reviewer.test.ts` — reading one item from one section of an instruction file, and `decide` with `loadConfig`.
- `test/scripts/facts-path-merge.test.ts` — `facts.mjs pad` in a temporary folder, so that the command and `decide` read the same `.claude/gates.json`.

## Reuse and UX

n/a — no UI. Reused: `decide` and `loadConfig` from `rails/hooks/lib/role-gate.mjs`, `inTemplate` from `scripts/kit/template-release.mjs`.

## Acceptance criteria

"Edit" is `decide` with an Edit by the main session (no `agent_type`) and the `.claude/gates.json` of this repo. "Asks" is a reason in `ask` and none in `deny`; "refused" is a reason in `deny`.

- **writing-repo-files/AC-1** — In "Sandbox and role gate" the item stands exactly once, between the item "Text for a commit or PR via" and the item "The Bash sandbox cannot write", with the literal text above; the item before it ends with "A script that writes in the repo: the next item." Test: `test/docs/writing-repo-files.test.ts`
- **writing-repo-files/AC-2** — The levels that the item names are the ones where Edit asks. Given `.claude/gates.json`, `rails/hooks/lib/role-gate.mjs`, `CLAUDE.md`, `docs/nieuwe-app.md` and `src/web/main.tsx`, then Edit asks in maintenance mode exactly when `node scripts/kit/facts.mjs pad <path>` prints a level that the item names without "outside the template", and outside maintenance mode exactly when it prints any level that the item names; where it does not ask, it is not refused either. Test: `test/docs/writing-repo-files.test.ts`
- **writing-repo-files/AC-3** — The examples that the level does not show are true: with maintenance mode on, Edit asks on an existing file under `test/rails/fixtures/` and under `test/setup/`, and is refused on a generated file, on a committed migration, on an ADR that goes from accepted back to proposed, on a spec that goes from withdrawn back to approved, and on a file in `.git/**`; the item names each of these groups. Each group is its own test case. Test: `test/docs/writing-repo-files.test.ts`
- **writing-repo-files/AC-4** — The settings are a second source that `pad` does not show: `permissions.ask` in `.claude/settings.json` holds `Edit(package.json)` and `permissions.deny` holds `Edit(.env)` and `Edit(.env.*)`, while `pad` prints `vrij` for `starter/package.json` and `.env`; the item names an `Edit` rule of that file, `.env*` and `.claude/**`. Test: `test/docs/writing-repo-files.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| A mechanical change also touches an excluded path | that path with Edit, the rest with the script | n/a |
| `package.json`, `pnpm-lock.yaml`, also in a folder such as `starter/` | the `Edit` rules under `ask` in `.claude/settings.json` have no folder, and such a pattern counts at every depth (measured for a `Read` rule: `docs/operations/sandbox-bewijs.md`); `pad` prints `vrij` for `starter/package.json`, so the item names those rules apart from the levels | n/a |
| A path under `.claude/` | out as a whole: Claude Code can ask there by itself, and the sandbox cannot write part of it | n/a |
| A file that git ignores, or that a script would create | not touched: the script takes its files from `git ls-files`, because `git diff` does not show the others | n/a |
| A kit command writes an `altijdVragen` path (`node scripts/kit/codeowners.mjs --schrijf`, `pnpm` for `pnpm-lock.yaml`) | allowed as now: the limit is on your own script | n/a |
| `./` or an absolute path in `facts.mjs pad` | it prints `vrij (standaard)` for every path, so the item says to spell the path as `git ls-files` in the repo root does | n/a |
| Two paths in one call of `facts.mjs pad` | it prints only the first and says nothing about the second, so the item says one path per call | n/a |
| `facts.mjs route` instead of `pad` | not usable here: with an ultra reason it leaves out the `voorReview` line | n/a |
| A clone of the template with another origin | maintenance mode is off, so Edit asks on `voorReview` too: it counts as outside the template | n/a |
| The tests in an app | they stop at once with `inTemplate`: the text of `CLAUDE.md` is then the app's | n/a |

## Also affects

- `CLAUDE.md` gets one line more: 35 of at most 50 (`check-docs`). It is on the path of every session, so `pnpm reading-path` reports about 1 KB of growth for `nieuwe-feature` and `lichte-fix` (a measurement, never red).
- Existing tests that read `CLAUDE.md`: found with `git grep -n -F -e 'CLAUDE.md' -- test`; none holds one of the two items, so none changes.
- A fragment `docs/template-changelog.d/claude-project-thread-28d2t1.md`, kind `changed`.
- Living specs: none. Searched `CLAUDE.md`, `TMPDIR` and `own script` in `docs/template/specs`. R-ROLE-10 already accepts that the role gate does not see an interpreter or an own script; it does not change.
- The rename of `altijdVragen` and `voorReview` to English (`rails/hooks/lib/bilingual.mjs`) takes this item along; AC-2 then turns red.
- No checks for database or routes: no migration, policy, permission or `test/security/app/resources.ts`.

## Out of scope

- Any change in the role gate, `.claude/settings.json`, agent files or scripts, also a check afterwards on what a script wrote (withdrawn in ADR 0091, R-ROLE-10).
- `AGENTS.md`: Edit, Write and the role gate exist only in Claude Code.
- `starter/`: an app made from the starter has its own guard and its own text.

## Test plan

Route: ultra, because a rule about the rights of the main session changes. The tester writes `test/docs/writing-repo-files.test.ts` before the text changes; every test starts red on its text part, and the part about the role gate already passes. AC-2 to AC-4 take the levels and the groups from the item in `CLAUDE.md`, not from a copy of the text, so that a word that is dropped or added there turns them red. No line numbers of `rolhek.mjs` in the test, and no assertion that something passes the role gate that it should see: another branch changes the role gate now.

The migration, the ADR and the spec of AC-3 exist only in the context of the test, so no test writes in the repo.

Commands: `pnpm exec vitest run test/docs/writing-repo-files.test.ts test/scripts/doc-refs.test.ts test/rails/reading-budget.test.ts`, then `pnpm ratchet`.

## Open questions

- **OV-1** — May the main session write files in the repo with its own script at all? (a) yes, for one mechanical change over many files, with the exclusions of the item; (b) no, only Edit and Write, and `sed -i`, which asks the owner each time, so an unattended run stops there. Recommendation: (a), because the excluded files keep every question and refusal, and `git diff` and the PR show the rest. The owner gave no explicit answer; the work goes on with the recommendation, as the owner asked for tonight, and landing the PR confirms it.
