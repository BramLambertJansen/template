---
status: approved
namespace: guard-asks-like-edit
---

# The guard of an app asks where Edit asks

## Goal

The guard of an app (`starter/hooks/guard.mjs`) gets three more questions: before the shell writes a file that Edit asks about, before a launcher can fetch a package, and before `find` writes in the folder of each file it meets.

Route: ultra (safeguards, an owner path). The tester writes the tests first; the owner lands the PR. The owner agreed to these three repairs on 29 December 2026; the choices under "Open questions" are our recommendation, and the owner decides them by landing the PR, which is also why the status is `approved`. The guard stays a safety net, no boundary.

## Roles and who sees what

"Main" is the main session, the `developer` and every other subagent without a rule of its own.

| What | Main | `tester` | `reviewer` |
|---|---|---|---|
| 1. A write to a file Edit asks about | asks | asks in a test path (`test/package.json` (example)), as Edit does; elsewhere refused as now (#17) | refused as now (#20) |
| 2. A launcher that can fetch a package | asks | refused as now (#17) | refused as now (#20) |
| 3. A write under `find -execdir` or `-okdir` | asks | refused as now (#17) | refused as now (#20) |

No refusal of today goes, in any role. A line with a refusal shows only the refusals, as now.

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no API route. The questions carry no number, like those for `.claude/hooks` and for an unknown program.

## Integration

n/a — no external service. The guard starts one `git ls-files`, and only for a pattern of part 1; it reads no settings file.

## Copy the shape of

- `starter/hooks/guard.mjs`: `sensitiveReason` in `checkTarget` (part 1), `launcherPlan` and `checkAllowed` (part 2), `checkIndirect`, which hands `unsureCwd` to the body, and `checkWrites` (part 3).
- `test/starter/guard-fewer-questions.test.ts`: the app repository on disk, exact texts, and its AC-14, which reads the settings.
- `test/support/guard-entry.ts`: the entry point in a real repository.

## Reuse and UX

No dependency, no screen, nothing in the code that the two guards share. All of it stands in `starter/hooks/guard.mjs`.

1. **Files Edit asks about.** `.github` in the root and everything under it, and `package.json` and `pnpm-lock.yaml` in every folder of the worktree, in any case, by the path as typed and by its real path. The rule stands in `checkTarget`, so it holds for every write the guard recognises there: a redirect, `cp`, `mv` (also away from it), `rm`, `tee`, `touch`, `ln` (also as the source), `git checkout`, `restore`, `mv` and `rm`. Reading, copying away from it, `git add` and a file of that name in the temp directory pass. Edit does not go through `checkTarget`: the settings ask there, once.
   - **A pattern that git expands itself** (a word with `pathspec` and `glob` set, such as a quoted `'*.json'`) asks when `pathspecRegex` of it, from the root, matches `package.json` or `pnpm-lock.yaml` in the root, or one of these files that git tracks. `Env` gets `askedFiles?: () => string[]` for those: `git ls-files` from the root, any case, read once and only for such a pattern. Without it, or when that command fails, only the two names in the root count. The word is also tried as a plain path. The refusal of `:(glob)…` and every other `:…` stays (#12).
2. **Launchers.** `npx <name>` passes only when `<name>`, the first word behind the flags of `npx`, is as typed one of `DEV_TOOLS`, before a wrapper, an assignment or a folder in front of a name is taken off. Those are commands of packages the app has itself, so in an installed app `npx` runs the local one. `pnpx` always asks. `mise exec` and `mise x` ask unless every tool in front of `--` is `node` or `pnpm`, bare or with `@` and a version of letters, digits, `_`, `.` and `-`. **The command behind the launcher is judged as now, next to the question**, so its refusals and its own questions stay. A tool that bash expands stays refused with the text of now.
3. **`find -execdir` and `-okdir`.** A command there for which `writeReaches` names a target asks, also behind a wrapper or a launcher. The bodies of such a `find` carry a mark of their own in `Env`, which nested bodies inherit; `unsureCwd` does not count, because a `cd` sets it too. Reading passes as now. A `find` with only `-exec` or `-ok` does not change.

| When | Text |
|---|---|
| 1 | `this changes <path>, which Edit asks about too: confirm`; `<path>` from the root of the repository, one question per word; for a pattern the first file it matches |
| 2, `npx` and `pnpx` | `<launcher> can fetch <name> as a package: confirm` |
| 2, `mise` | `mise exec can install <tool> first: confirm`; `<tool>` is the first other tool, as typed |
| 3 | `<program> under find -execdir or -okdir writes in the folder of each file: confirm` |

Every other question and refusal keeps its text.

## Acceptance criteria

"Passes" is no refusal and no question; "asks" is a question and no refusal, with the text above. Unless a criterion says otherwise, the agent is the main session, in the root of an app repository on disk that does not lie in the temp directory, with the named files there.

- **guard-asks-like-edit/AC-1** (risk) — These ask with the text of part 1: `echo x > package.json`, `cp a.ts src/package.json`, `cp package.json src/`, `cp a.ts .github/`, `mv package.json x`, `rm -rf .github`, `echo x | tee -a pnpm-lock.yaml`, `touch PACKAGE.JSON`, `ln -s package.json y`, `cd src && echo x > ../package.json`, `mise exec node@22 -- cp a.ts package.json`, `echo x > .GITHUB/x.yml`, `find .github -name '*.yml' -exec sed -n 1,20p {} \;` (OV-1), and `touch package.json pnpm-lock.yaml` with both files. Test: `test/starter/guard-asks-like-edit.test.ts`
- **guard-asks-like-edit/AC-2** (risk) — So do `git checkout -- package.json`, `git checkout main -- src/package.json`, `git restore package.json`, `git restore --staged package.json`, `git rm --cached package.json`, `git mv package.json x` and `git rm -r .github`. Test: `test/starter/guard-asks-like-edit.test.ts`
- **guard-asks-like-edit/AC-3** (risk) — Given a link `ghlink` to `.github` and `pkglink` to `package.json`, then `cp a.ts ghlink/x.yml` and `echo x > pkglink` ask with the real path in the text. Test: `test/starter/guard-asks-like-edit.test.ts`
- **guard-asks-like-edit/AC-4** (risk) — For each `Edit(<pattern>)` rule under `ask` in `starter/.claude/settings.json`, read from that file, `echo x > <file>` and `rm <file>` ask for a file the pattern covers, and for a pattern without a `/` also for one in a subfolder and one in other capitals. Each gives one question: the two `.claude` patterns with their text of now, the others with that of part 1. The test fails on a pattern for which it has no file, so a new rule there gets one. Test: `test/starter/guard-asks-like-edit.test.ts`
- **guard-asks-like-edit/AC-5** — These pass: `cat package.json`, `cp package.json x.json`, `cp .github/x.yml x`, `cat package.json > "$TMPDIR/package.json"`, `git add package.json .github`, `git diff package.json`, `echo x > my-package.json`, `echo x > package.json.bak`, `echo x > .githubx` and `echo x > src/.github/x`. Test: `test/starter/guard-asks-like-edit.test.ts`
- **guard-asks-like-edit/AC-6** — The guard itself has no question for the tool Edit on `package.json` and `.github/x.yml` (example), and exactly one for `pnpm exec prettier --write package.json`, with its text of now. Test: `test/starter/guard-asks-like-edit.test.ts`
- **guard-asks-like-edit/AC-7** (risk) — These ask with the text for `npx` and `pnpx`: `npx cat a`, `npx -y ls`, `npx -- cat a`, `npx --no-install cat a`, `npx pnpm lint`, `npx git status`, `pnpx cat a`, `pnpx eslint src`, `npx user/eslint .`, `npx ./eslint src`, `npx ESLINT src`, `npx timeout 5 eslint src`, `pnpm exec npx cat a`, `timeout 5 npx cat a` and `git ls-files | xargs npx cat`. `npx tsx a.ts` and `npx eslint@8 src` have it next to their question of now. Test: `test/starter/guard-asks-like-edit.test.ts`
- **guard-asks-like-edit/AC-8** — `npx eslint src`, `npx --yes tsc --noEmit`, `npx vitest run`, `npx playwright test`, `npx prettier --check a.ts`, `npx vite build` and `git ls-files | xargs npx prettier --check` pass. Each of these six names is a command (`bin`) of an installed package that `starter/package.json` names. Test: `test/starter/guard-asks-like-edit.test.ts`
- **guard-asks-like-edit/AC-9** (risk) — `mise exec ripgrep -- ls`, `mise x npm:x@1 -- cat a`, `mise exec node python -- ls`, `mise exec core:node -- ls` and `mise exec Node -- ls` ask with the text for `mise`; `mise exec -- pnpm lint`, `mise x node -- ls` and `mise exec node@22 pnpm@12.1.0 -- vitest run` pass. Test: `test/starter/guard-asks-like-edit.test.ts`
- **guard-asks-like-edit/AC-10** (risk) — For each prefix `npx`, `npx -y`, `pnpx`, `mise exec ripgrep --` and `mise x node ripgrep@14 --`, and each of the commands `git push origin main`, `git commit --no-verify -m x`, `gh pr merge 1`, `rm -rf ..`, `rm <a committed migration>`, `cat .env`, `cp a.ts .git/config`, `sed -i s/a/b/ a.ts`, `python3 -c x` and `bash -c 'ls'`: the refusals hold every refusal of the bare command. Test: `test/starter/guard-asks-like-edit.test.ts`
- **guard-asks-like-edit/AC-11** (risk) — `mise x a b c $X -- ls` stays refused with the text on a tool name, `echo a | xargs -I{} mise exec {} -- cat x` with the text of `xargs`, and `npx $X` with its texts of now. `mise exec ripgrep -- pnpm add zod` and `npx rm package.json` ask with both questions. Test: `test/starter/guard-asks-like-edit.test.ts`
- **guard-asks-like-edit/AC-12** (risk) — These ask with the text of part 3: `find src -name x -execdir cp y z \;`, the same with `-okdir`, `find logs -name x.log -execdir rm {} +`, and, behind `find src -execdir`, `touch y \;`, `nice touch y \;`, `pnpm exec cp a b \;`, `mise exec node@22 -- touch y \;`, `find . -exec cp a b \; \;` and `cat {} \; -exec cp a b \;`. Test: `test/starter/guard-asks-like-edit.test.ts`
- **guard-asks-like-edit/AC-13** — `find src -execdir cat {} \;`, `find src -execdir ls \; > a`, `find src -execdir npx eslint a.ts \;`, `find src -exec cp {} "$TMPDIR/" \;`, `find logs -name x.log -exec rm {} \;` and `cd src; pnpm exec touch y` pass, as now. Test: `test/starter/guard-asks-like-edit.test.ts`
- **guard-asks-like-edit/AC-14** (risk) — Behind `find src -execdir` these stay refused with their texts of now: `cp a /etc/x \;`, `touch .env \;`, `git rm x \;` and `sh -c 'cp a b' \;`. Test: `test/starter/guard-asks-like-edit.test.ts`
- **guard-asks-like-edit/AC-15** (risk) — For the `tester`, `cat a.ts > test/package.json` asks; `echo x > package.json`, `npx cat a`, `mise exec ripgrep -- ls` and `find test -execdir cp a b \;` stay refused (#17). For the `reviewer` all five stay refused (#20). Test: `test/starter/guard-asks-like-edit.test.ts`
- **guard-asks-like-edit/AC-16** — Given the entry point on a real repository, then `echo x > package.json`, `npx cat a` and `find src test -execdir touch y \;` end with code 0 and the JSON of a question, which holds each text once, and `npx git push origin main` with code 2 and the text on stderr. Test: `test/starter/guard-asks-like-edit-entry.test.ts`
- **guard-asks-like-edit/AC-17** (risk) — Given the entry point on a real repository that tracks the files, then these ask with the file in the text: `git restore '*.json'`, `git restore '[p]ackage.json'` and `git checkout -- 'P*.JSON'` (`package.json`), `git restore 'src/*.json'`, `git restore 'src*json'` and `cd src && git restore '*.json'` (`src/package.json` (example)), `git checkout main -- '*.yml'` (`.github/x.yml` (example)) and `git restore 'src/[id]/package.json'` (that file). `askedFiles` is read once for a line with two such patterns, and not at all for `git restore package.json`. Test: `test/starter/guard-asks-like-edit-entry.test.ts`
- **guard-asks-like-edit/AC-18** — In the same repository `git restore '*.md'`, `git restore 'docs/*.json'`, `git checkout -- 'docs/*'`, `git rm 'logs/*.log'` and `git add '*.json'` pass; `git restore 'src/*.ts'` (a generated file), `git restore src` and `git restore ':(glob)**/package.json'` stay refused, and `git restore .` keeps its one question, with their texts of now. Test: `test/starter/guard-asks-like-edit-entry.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| One `find` with `-execdir` and `-exec` | The mark holds for all bodies of that `find`, so a write behind its `-exec` asks too (AC-12) | n/a |
| Two starts of `find`, one body that writes | One question on screen: equal texts are shown once, as now (AC-16) | n/a |

## Also affects

- **Existing tests: none changes.** Measured on 29 December 2026 with a throwaway copy that holds these three parts: all 6,464 tests of the 33 test files that load the guard or its rows pass, and none of 1,844 commands of earlier sessions gets another verdict. So `test/hooks/dropped-rows.json` gets no line; a row that turns red in the build is a stop, not a change.
- `docs/plans/backlog/starter-design.md`, changed by the main session. No new number and no changed row in the table: #1 to #36 stay as they are. In section 1:
  - "Built", behind "or to `.claude/settings*.json` asks": ", and so does a shell write to a file Edit asks about (`.github`, `package.json`, `pnpm-lock.yaml`; spec `guard-asks-like-edit`)".
  - The item on launchers gets: "A launcher that can fetch a package asks, next to what the command behind it gives: `npx` with a name that is no dev tool, `pnpx`, and `mise exec` with a tool other than `node` or `pnpm`. A write under `find -execdir` or `-okdir` asks too."
- Ticket 94 closes with this PR, with its row in the list of tickets (main session).
- Specs read and unchanged: `guard-fewer-questions.md`, `starter-guard-commands.md`, `starter-guard-gaps.md`, `guard-hard-core.md`, `guard-package-launchers.md`, and `gate-launchers.md` but for one planning remark on ticket 94. Searched there, in `starter/`, `.claude/` and `test/`: `npx`, `pnpx`, `mise exec`, `-execdir`, `package.json`. No shipped text tells an agent to use a form that now asks.
- `docs/template-changelog.d/`: a new fragment named after the branch, `soort: gewijzigd`: the three questions, and that a running app gets them with the next update of its kit.
- Nothing is generated from a spec: there is no index file. `pnpm ratchet` reads the headings and each `Test:`; once the test file names the ids, the main session removes `(new)` here. `.kit/*.json` and `starter/.claude/settings.json` stay unchanged.
- Checks: `pnpm ratchet`, `pnpm check:language`, `pnpm check:budget` with a `Factory-growth:` line, `pnpm check:floor` (the PR body opens with `Protection:`, `Proof:` and `Undo:`), `typecheck`, `lint`. Not touched: `check:migrations`, `check:secdef`, `test:db`, permissions, the role gate, `allowed-tools`.

## Out of scope

The role gate of the template and the code both guards share, the settings of the starter, a new release, and every other rule of the guard. Known limits: the guard is a best-effort first line and claims no completeness (`docs/plans/backlog/starter-design.md`, section 1).

## Test plan

1. The tester writes AC-1 to AC-18. Red first: AC-1 to AC-4, AC-7, AC-9, AC-12, AC-15 to AC-17 and the last sentence of AC-11. Green before and after, against a rule that is too wide or a refusal that gets lost: the others.
2. The developer builds until green and runs the 33 test files again, and the main session compares old and new on the real commands again; the PR gives both numbers.
3. Two extra readers, the reviewer and the skill `security-review`.

## Open questions

- **OV-1 ✅ decided** — Harmless input that asks too: `git restore --staged package.json` and `git rm --cached`, which change only the index, `npx --no-install <name>`, which fetches nothing, a write under `-execdir` to a path that is written out in full, and `find .github … -exec sed -n …`, because the guard counts `sed` there as a change. One plain rule per part, with a question and no refusal, and the same as the guard does today for the settings of the agent. Chosen on our recommendation; the PR names it and the owner decides by landing it.
- **OV-2 ✅ decided** — The `tester` gets the question for a `package.json` in a test path, because Edit asks it there too. Chosen on our recommendation, in the same way.
- **OV-3 ✅ decided** — A pattern that git expands counts as the files it matches (part 1). Chosen on our recommendation, in the same way.
