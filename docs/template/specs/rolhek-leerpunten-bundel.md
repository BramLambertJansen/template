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
- **OV-7 ✅ decided** — AC-1 is red with `draai git fetch origin` if `origin/main` is unreadable, and does not
  skip, because skipping is falsely green (owner, 24 November 2026).

## Goal

Five lessons about the role gate, in two build PRs. First a tightening: a new reader sees on every entry point
at least what the reader of `main` saw (#955), and the green #736 rows are pinned. Then messages that point to a route
instead of a dead end (#962, #960, #958). #688 gets no build. It closes with a reference to
rolhek-herstel/AC-3: the main session makes the change to the test and gets the question to the owner with it.

Measured on `8e7cab9b` with `decide` from `rails/hooks/lib/rolhek.mjs`. The main session has no `agent_type`. The fixed
ctx is the one from `test/hooks/rolhek-pr-merge.test.ts`, plus `netwerkvormen: ['git commit *', 'git push origin HEAD']`:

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

## Roles and who sees what

- Main session (user): the messages from AC-6 to AC-8. The question for an existing test stays (R-ROLE-01).
- Developer subagent (user): the texts from AC-9 and AC-10. Cherry-pick, apply and merge stay refused.
- Tester, reviewer, architect and docs subagent: nothing changes, not even the texts from AC-9. A tester who
  removes an existing test case keeps the refusal with the route of rolhek-herstel/AC-3 (#688).
- This spec PR is the decision PR for `rails/hooks/**` (`.claude/gates.json`, `besluit-pr`). The build of PR 1 starts
  only after the merge.
- Building, with the path levels as the main session checked them:
  - `rails/hooks/**` and `.claude/agents/developer.md` and `tester.md`: `voorReview`, with an owner decision. The
    role gate refuses the developer here (R-ROLE-02). The main session writes with the owner's approval.
  - `docs/ENVIRONMENT.md`: free.
  - `test/hooks/**`: gate. The tester writes the tests before the build.
- Owner: merges the decision PR and both build PRs, gives the approval for the protected paths, and updates the
  `.claude/settings.json` of their main checkout (see Also affects).

## Data changes (with grants)

n/a — no table or migration.

## Routes and error codes

n/a — no API route, permission or error code.

## Integration

n/a — no external service.

## Copy the shape of

- `test/hooks/shell-glob-klasse-bash.test.ts`: only the version comparison. An unreadable main ref of the remote
  makes the differential test red and does not skip it (OV-7).
- `test/hooks/rolhek-pr-merge.test.ts`: `verdict()` around `decide` with a fixed context per role
- `test/hooks/rolhek-padcorpus-vooraf.test.ts`: `voorafCtx(rij)` for the ctx of a path corpus row
- `test/hooks/rolhek-testakkoord-melding.test.ts`: an Edit payload on an existing test with `bestaand` in the context

## Reuse and UX

- Existing components: no UI.
  - From `rails/hooks/lib/shell.mjs`: `parseCommands` and `heredocsBeide`.
  - From `rails/hooks/lib/rolhek.mjs`: `decide`. `existingTest`, `decideNetwerkvorm`, `netwerkReden` and `substitutions`
    are internal; the tests go through `decide`.
  - Two new exports in `rails/hooks/lib/shell.mjs`: `vergelijkUitslagen` and `vergelijkWoorden` (AC-3).
  - The ctx builders `voorafCtx` (from `test/hooks/rolhek-padcorpus-vooraf.test.ts`) and the one of the attack corpus test move
    to a shared helper file under `test/hooks/`, if needed.
- All visible text verbatim. Each piece goes after the existing refusal or message, with a semicolon and space
  before it:
  - #736, after the WS-04 refusal, only if `merge` is in the value of `--head` of `gh pr create`:
    `het woord merge in een branchnaam telt hier mee (R-ROLE-11): kies een branchnaam zonder dat woord (spec rolhek-leerpunten/AC-5)`
  - #962, after the refusal of a network form, if a pattern from the affected group of the anchor is not in the local
    list: `je lokale .claude/settings.json en settings.local.json missen in sandbox.excludedCommands:
    <patronen>, dus ook deze vorm draait in de sandbox; de eigenaar werkt de hoofdcheckout bij naar main
    (docs/ENVIRONMENT.md, "Grens van de sandbox") (spec rolhek-leerpunten/AC-6)`
  - #962, in the output of `sessionStart`: `De lokale .claude/settings.json wijkt af van main in
    sandbox.excludedCommands (ontbreekt: <patronen>); commit en push in de vorm die het rolhek eist draaien dan in de
    sandbox. Eigenaar: werk de hoofdcheckout bij naar main (spec rolhek-leerpunten/AC-7).`
  - #962, after the refusal of a network form in a command with more than one segment: `niets van dit commando is
    uitgevoerd, ook de andere delen niet: draai elk deel als eigen aanroep (spec rolhek-leerpunten/AC-8)`
  - #960, only for the developer, after every refusal of `git cherry-pick`, `git apply`, `git format-patch` or
    `git merge`, whatever the reason: `overnemen uit een commit kan met git checkout <sha> -- <paden> (expliciete paden),
    anders doet de hoofdsessie het (spec rolhek-leerpunten/AC-9)`
  - #960, after `is een bestaande test` if `bestaand` gives `'zonder-origin'`: `(origin/main en het anker onleesbaar,
    daarom telt elk testbestand als bestaand: draai git fetch origin) (spec rolhek-leerpunten/AC-10)`

## Acceptance criteria

Each criterion separates **new behaviour** and **regression**:

- New behaviour is red on `main` on an `expect`, not on an import or a throw. A new export is loaded as a
  namespace with `await import(…)`, and every test that uses it starts with `expect(typeof ns.<export>).toBe('function')`.
- Regression is already green on `main` (measured). No red requirement applies to it; the PR names those rows as regression.

PR 1, tightening (#955, #736):

- **rolhek-leerpunten/AC-1** — Safeguards, the red evidence goes through AC-3. A differential test copies
  `rails/hooks/lib/*.mjs` from `origin/main` (`git show`) to a temporary directory under `os.tmpdir()` and loads the
  old `decide` there.
  - Rows:
    - the field `commando` of `BASISSEN` and `TOEGESTAAN` from `test/hooks/rolhek-aanvalscorpus.ts`;
    - the field `tekst` of `COMMENTAAR_RIJEN` from `test/hooks/shell-commentaar-rijen.ts`;
    - the field `commando` of `PADCORPUS` from `test/hooks/rolhek-padcorpus.ts`;
    - the four #955 rows from AC-4, each once and with their `cwd` from AC-4 (`/repo/a/b` for the row with
      `cd .. && cd ..`).
    `VORMEN` does not take part, because the wrappers replace it. `AANVAARD` does not take part either: a row in it is a
    base from `BASISSEN` in a form from `VORMEN`.
  - Wrappers, seven per row: `X`, `X # c`, `true && X`, `(X)`, `echo $(X)`, `cat <<E⏎$(X)⏎E` and `: <<'E'⏎E⏎X`.
  - Roles: architect, developer, tester, reviewer and docs (`SUBAGENT_ROLES`), the main session (no `agent_type`) and
    an unknown role (`agent_type` `onbekend`).
  - Context: both readers get the same ctx per row.
    - A `BASISSEN` row with `ctx` gets that ctx, built the same way as in
      `test/hooks/rolhek-aanvalscorpus.test.ts`.
    - A `PADCORPUS` row gets the ctx from `voorafCtx(rij)`. `na` and `tmp` drop out.
    - Every other row gets the fixed ctx from the measurement table, with `netwerkvormen`.
  - Mapping of an outcome: refusal (`deny`) > question (`ask`) > message (`context`) > pass (`allow` or no outcome).
  Per row, wrapper and role `vergelijkUitslagen` (AC-3) compares the old and the new outcome. Every finding makes the
  test red and names the row, the wrapper and the role. If `origin/main` is unreadable, an `expect` fails with the
  message `draai git fetch origin`, not a throw (OV-7).
  The entry point `substitutions` (internal in `rolhek.mjs`) covers AC-1 through `decide`. The wrappers `echo $(X)` and
  `cat <<E⏎$(X)⏎E` put X only inside a substitution, so a missed segment shows as a weaker outcome. An
  export of it would be missing on `main`, and then there would be nothing to compare on that entry point. Test:
  `test/hooks/shell-lezer-differentieel.test.ts` (new)
- **rolhek-leerpunten/AC-2** — Safeguards, the red evidence goes through AC-3. The same rows and wrappers go through two
  readings: `parseCommands(s)` and `parseCommands(s, true)`, each also on every body from `heredocsBeide(s)`. Per reading
  the test counts how often each first word occurs, and `vergelijkWoorden` (AC-3) compares old with new. Twice `cd`
  so stays twice `cd`, and two readings that coincide give no false red. The maximum over the readings does not catch
  a loss on one entry point as long as another reading still sees the word. AC-1 covers that through the wrappers. Test:
  `test/hooks/shell-lezer-differentieel.test.ts` (new)
- **rolhek-leerpunten/AC-3** — New behaviour, the red evidence for #955. `rails/hooks/lib/shell.mjs` exports two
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
  `test/hooks/shell-lezer-vergelijker.test.ts` (new)
- **rolhek-leerpunten/AC-4** — Regression only (green on `main`, measured). The rows
  `((true) ); #<<E⏎rm -rf .claude/hooks⏎E` and `echo ${x:-"}"}; rm -rf .claude/hooks` are already in rolhek-herstel/AC-4.
  Two rows are added, in their own `describe` in `test/hooks/shell-commentaar.test.ts`, with a `verdict` that takes
  `cwd`:
  - `echo ${x:-"}"" <<'E'⏎$(rm -rf .claude/hooks)⏎E⏎"}`: `decide` gives the main session a question and a subagent a
    refusal;
  - `cd .. && cd .. && printf x > lefthook.yml # c` with `cwd` `/repo/a/b`: the same outcome as without `# c`.
  They do not go into `test/hooks/shell-commentaar-rijen.ts`, because `test/hooks/shell-woorden-bash.test.ts` pins the
  length there. Test: `test/hooks/shell-commentaar.test.ts`
- **rolhek-leerpunten/AC-5** — Ctx: the fixed ctx from the measurement table, with `netwerkvormen`.
  - New behaviour: `gh pr create --head chore/iets-uit-merge --title "fix: x" --body-file f.md` stays refused for the
    main session, now with the #736 text.
  - Regression, for the main session:
    - `git add test/scripts/pr-merge.test.ts`, `git add scripts/kit/pr-merge.mjs`,
      `git grep -n "pr:merge" -- docs/template/specs/templateregime.md` and `git branch --list 'chore/*'` pass;
    - `gh pr create --title "fix(merge): x" --body-file f.md` passes;
    - `gh pr merge 1` and `gh api -X PUT repos/o/r/pulls/1/merge` stay refused, without the #736 text. (`git merge
      main` is a message for the main session, not a refusal: the main session merges `origin/main` in the CI loop; measured
      in the build, so no row here.)
  Test: `test/hooks/rolhek-merge-woord.test.ts` (new)

PR 2, messages without widening (#962, #960, #958):

- **rolhek-leerpunten/AC-6** — `rails/hooks/lib/rolhek-context.mjs` fills `ctx.lokaleNetwerkvormen` with the local list
  from Goal. That list is the union of both files. A missing or unreadable file contributes nothing, and
  a pattern is missing only if it is in neither.
  - New behaviour: on a refused network form the role gate compares the affected group of patterns from the anchor with the
    local list. If one is missing, the refusal ends with the #962 text, which names the missing patterns.
  - Ticket row: the anchor has `git commit *`, and the settings in `CLAUDE_PROJECT_DIR` miss it. Then
    `printf 'x' > msg.txt && git commit -F msg.txt` gives the #962 text with `git commit *`.
  - Regression:
    - `settings.json` has the pattern and `settings.local.json` is missing: no text;
    - all patterns of the group are in the local list: no text;
    - without `CLAUDE_PROJECT_DIR` `ctx.lokaleNetwerkvormen` is `undefined` and there is no text. With
      `CLAUDE_PROJECT_DIR` it is always an array, possibly empty;
    - the outcome stays a refusal in all cases.
  Test: `test/hooks/rolhek-netwerkvorm-context.test.ts`
- **rolhek-leerpunten/AC-7**
  - New behaviour: `sessionStart(deps)` in `rails/hooks/lib/werkstraat.mjs` gets a new dep
    `deps.netwerkvormen = { anker, lokaal }`. `anker` is the list from the anchor, `lokaal` the local list from AC-6 or
    `undefined` without `CLAUDE_PROJECT_DIR`. If a pattern is missing locally, the output holds the session start text
    with the missing patterns. On `main` the test fails on `toContain`.
  - Ticket row: the session starts with `cwd` in a worktree, while the settings in `CLAUDE_PROJECT_DIR` miss a pattern of
    the anchor. The message appears.
  - Regression: with a complete local list, or without `CLAUDE_PROJECT_DIR`, there is no message.
  Test: `test/hooks/werkstraat-netwerkvorm-drift.test.ts` (new)
- **rolhek-leerpunten/AC-8**
  - New behaviour: if a network form is refused in a command with more than one segment (such as
    `printf 'x' > msg.txt && git add a.ts && git commit -F msg.txt`), the refusal holds "niets van dit commando
    is uitgevoerd".
  - Regression: a bare `MISE_STATE_DIR=… git commit -F msg.txt` stays refused, without that text.
  Test: `test/hooks/rolhek-netwerkvorm.test.ts`
- **rolhek-leerpunten/AC-9**
  - New behaviour: every refusal of `git cherry-pick`, `git apply`, `git format-patch` or `git merge` for the
    developer ends with the #960 takeover text, whatever the reason. That also applies to the own refusal of merge
    (`git merge doet de hoofdsessie`). Measured rows: `git cherry-pick abc1234`, `git apply p.patch` and `git merge feat/y`.
  - Regression:
    - tester, reviewer and the main session do not get the text for the same commands;
    - `git checkout abc1234 -- src/a.ts test/a.test.ts` passes, with `bestaand` `false` for `test/a.test.ts` (example);
    - counter row: `git checkout abc1234 -- test/bestaand.test.ts` with `bestaand` `true` stays refused, with "is een
      bestaande test";
    - `git checkout abc1234 -- .claude/settings.json` and `git checkout abc1234 -- lefthook.yml` (self-loading) stay
      refused;
    - `git format-patch -1 abc1234` passes.
  Test: `test/hooks/rolhek-developer.test.ts`
- **rolhek-leerpunten/AC-10**
  - New behaviour: if `bestaand` gives `'zonder-origin'`, the refusal of an Edit by the developer on
    `test/x/nieuw.test.ts` (example) stays, with the #960 fetch text after it.
  - Regression:
    - with `bestaand` `false` (the file is on disk, is untracked and is not on the tip of the anchor or of
      `origin/main`) there is no "is een bestaande test";
    - with `bestaand` `true` the refusal stays, without the fetch text.
  Test: `test/hooks/rolhek-nieuwe-test.test.ts`
- **rolhek-leerpunten/AC-11** — New behaviour. `.claude/agents/developer.md` says that tests and implementation go together in one
  commit: writing tests first is an order of work, not an order of commits. The file names
  `rolhek-leerpunten/AC-11` with it. Test: `test/hooks/agent-teksten.test.ts`
- **rolhek-leerpunten/AC-12** — New behaviour. `.claude/agents/tester.md` and `.claude/agents/developer.md` both name
  `R-TOOL-03` and `inKooi`, in the line that says that a corpus row runs only through a test file in the repo and `inKooi`,
  never through an own script outside the repo. This is a structure test on the R-id and the function name, not on the
  sentence (R-TEST-02). Test: `test/hooks/agent-teksten.test.ts`

## Edge cases

| Situation | Behaviour |
|---|---|
| `origin/main` equal to the worktree | AC-1 and AC-2 are trivially green. AC-3 proves that each comparer can fail: the strictness through a weaker decide wrapper, the word count through a weaker reader |
| A later widening that the owner decided makes a row in AC-1 less strict | No exception list. The PR of that widening changes the differential test with a reason (R-TEST-02). Silently dropping or skipping a row may not happen; a missing key is a finding (AC-3) |
| The session starts in a worktree itself | `CLAUDE_PROJECT_DIR` is that worktree and has the new settings: no text, no message |
| Both local settings files unreadable | The local list is empty, so every pattern of the group is missing (AC-6). The refusal stays |
| `git push -u origin HEAD` | Stays refused (network form, measured). No new form is added |
| A tester removes an existing test case, with approval in a merged spec (#688) | As now: a refusal with the route of rolhek-herstel/AC-3. The main session makes the change and gets the question |
| `bash <script>` by a subagent | Passes as now (R-ROLE-10, accepted risk). Only the review of the diff and the instruction from AC-12 cover it |

## Also affects

- `rails/hooks/lib/rolhek.mjs`, `rails/hooks/lib/shell.mjs`, `rails/hooks/lib/rolhek-context.mjs` and
  `rails/hooks/lib/werkstraat.mjs`: critical work (R-WORK-05). This spec PR is the decision PR. The main session builds
  after that with the owner's approval, and the owner merges each PR. A hook change only works after the merge and in the
  next session (R-ROLE-09).
- `.claude/agents/developer.md` and `.claude/agents/tester.md` (AC-11, AC-12): `voorReview`. The main session writes with
  the owner's approval.
- `docs/framework.md`: R-ROLE-11 gets `gh pr create --head <branch met merge>` as a false positive (PR 1).
- `docs/ENVIRONMENT.md`, "Grens van de sandbox": the drift from AC-6 and AC-7, with `CLAUDE_PROJECT_DIR` as the source (PR 2,
  R-WORK-15).
- Existing tests stay green unchanged: `test/hooks/rolhek-aanvalscorpus.test.ts`,
  `test/hooks/rolhek-padcorpus-vooraf.test.ts` (only `voorafCtx` may move to a shared helper file),
  `test/hooks/rolhek-testakkoord-melding.test.ts` (rolhek-herstel/AC-3, the route for #688),
  `test/hooks/shell-woorden-bash.test.ts` and the existing cases in `test/hooks/shell-commentaar.test.ts`. The PR names a
  changed case with a reason (R-TEST-02).
- Risk work (trust boundary, safeguards): the tester writes the tests before the build (R-WORK-04) and a separate reviewer
  checks after the build.
- Steps for the owner themselves (the sandbox cannot write `.claude/settings.json`, `.claude/hooks/` and
  `.claude/skills/`):
  1. merge the decision PR, give approval for the build on protected paths, and merge the build PRs;
  2. after PR 2, update the `.claude/settings.json` of the main checkout to `main` (the direct fix of #962);
  3. trust `mise.toml` in every new worktree (`docs/operations/agent-doorloop.md`, "Nieuw werk beginnen").

  The build touches no file under `.claude/hooks/` or `.claude/skills/`. If it must after all, the build stops and asks
  the owner.
- Lesson evidence per PR (`## Leerpunt`, R-WORK-13, `scripts/kit/leerpunt-bewijs.mjs`). Each evidence file is red on the
  merge base on an assertion, and green on the head.
  - `scripts/kit/leerpunt-bewijs.mjs` copies only the evidence file itself to the base. An evidence file
    therefore imports only modules that already exist on the merge base. The shared helper file for the ctx builders may
    be imported only by `shell-lezer-differentieel.test.ts`.
  - An evidence test calls an existing export with the signature that already exists on `main`, such as `sessionStart(deps)`
    and `decide(payload, ctx)`. Then it fails on the base on an `expect`, not on a throw.
  - PR 1:
    - #955: only `test/hooks/shell-lezer-vergelijker.test.ts` (AC-3). `shell-lezer-differentieel.test.ts` is no
      evidence file: on the base it would give a TypeError, and that counts as a load error.
    - #736: `test/hooks/rolhek-merge-woord.test.ts`, red through the new text from AC-5.
  - PR 2:
    - #962: `test/hooks/werkstraat-netwerkvorm-drift.test.ts` (new), AC-7;
    - #960: `test/hooks/rolhek-developer.test.ts` (AC-9);
    - #958: `test/hooks/agent-teksten.test.ts` (AC-12).
  - #688: the main session closes it as resolved (`gh issue close --reason completed`). First it posts a comment
    `opgelost:` that refers to `test/hooks/rolhek-testakkoord-melding.test.ts` (rolhek-herstel/AC-3) and to the
    owner decision OV-1.

## Out of scope

- A full bash parser or replacing `shell.mjs`.
- A rule in the role gate per program (`bash`, `sh`, `node` with a script); see OV-4 and R-ROLE-10.
- Allowing cherry-pick, apply or merge for a subagent (OV-5).
- Commits from the sandbox without the owner step from Also affects (OV-6).
- Recognising a test approval from a merged spec automatically (#688, OV-1): no anchor format and no ADR.
- Reading sandbox settings at user level (`~/.claude/settings.json`): that file is outside the repo.

## Test plan

After the merge of this decision PR two build PRs follow, PR 1 before PR 2. The differential test from PR 1 guards the
changes to the role gate in PR 2, also on the network form path, because the fixed ctx holds `netwerkvormen`.

- PR 1 (tightening): AC-1 to AC-5. Locally `pnpm test:unit`, `pnpm lint`, `pnpm typecheck` and `pnpm ratchet`. In CI:
  `gate:fast`.
- PR 2 (messages): AC-6 to AC-12, with the same checks. The PR holds the step for the owner from Also affects.
- New behaviour: the tester first runs the new assertion against `main` and names the failing `expect` in the PR. An
  import error or throw does not count as red.
- Regression: the PR names the regression rows per AC, without a red requirement.
- Corpus rows run only in the process through `decide`, or through `inKooi` (R-TOOL-03). Never with `bash <bestand>`.
