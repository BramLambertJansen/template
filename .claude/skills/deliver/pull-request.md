# Push, PR and CI in the template

Check first that the route and its roles match framework §8; on ultra the skill `security-review` ran too, for login, permissions, RLS, money or an integration also [`claude-security`](../../../docs/ENVIRONMENT.md#plugins-from-others). The gates now: `node scripts/kit/feiten.mjs gates`.

## Together in one response

None of the steps, checks and stops below is dropped, and all final checks stay.

- After the reviewed commit: the push and `git fetch origin main`.
- After both succeeded: the PR template (`.github/pull_request_template.md`), the lesson search, `pnpm meting --trend` and `pnpm leespad`.
- The title and body files, complete except what only exists after CI. Next response: `pnpm pr:preflight <route> <body-file>`, its output in the body. Then the PR:
  `pnpm pr:create .pr-text/title.txt .pr-text/body.md` (that ignored directory), with `--draft` last when the task asks for a draft.
- After green, as the last work of the session: `pnpm meting --pr-tabel --branch <branch>`, the retro and any measurement the
  task asks for, each once. Then update the description once.

## CI loop until green

1. **Push** with `git push origin HEAD` (no `-u`: the role gate refuses that form). Being behind `main`, also when the pre-push warns about it,
   is no reason to bring it in. A conflict, a red check or a refusal that names `main`, or a migration on `main` before `pr:snapshot` is:
   `git merge --no-commit origin/main`, then `git commit -F <bestand>` (the bare merge cannot sign in the cloud). If
   `git diff --name-only HEAD...origin/main -- .claude/skills .claude/agents .claude/hooks .claude/settings.json .claude/settings.local.json` shows anything, then
   `node scripts/kit/bijhalen.mjs main`, update the named paths that the sandbox cannot write with Edit (owner approval), `git diff --quiet -- <paden>`
   and only then `git commit -F <bestand>`; no `add -u`/`-A`/`.`/`commit -a` before that (`docs/operations/recepten.md`).
2. **Lessons, before opening the PR.** Search the open lessons the work touches ("Search lessons" on `docs/operations/recepten.md`). If the PR resolves one, the description
   gets `Closes #<nr>` and the section `## Lesson` with evidence. Only in the template itself: in an app `#<nr>` points to an issue of the app, so never a
   closing keyword there; the outcome is `deels` or a comment.
3. **Preflight.** `pnpm pr:preflight <route> <body-file>` says who lands by path and refuses missing text (`pnpm check:brief <body-file>` included). Full with added or changed behavior is the owner's, also when it names the main session.
   On exit 1 fix the named cause. Never split one change to land part of it without the owner.
4. **The description.**
   - When `guard files touched` in the review package is not `0`, it opens with the lines `Protection:`, `Proof:` and `Undo:` of the PR template; only
     attribution lines may stand above them. Write them before the review. Copy that signal line with all its rows under `## Signals`, and again from the new package after a later
     commit that touches a floor file. A row or test that a feature needs in a floor file goes along with that feature; a drop or a changed guard gets its own
     PR. Guideline: at most three such PRs a week.
   - Then `## In plain words`: three to six sentences without jargon about what was done, why and what it delivers. The message to the owner starts with it
     too; on lite the plan card comes before it (skill `intake`). A `### Plan card` that already stands there stays.
   - The line `Route: <lite|full|ultra>: <reason>` under `## What and why`: the route that was followed.
   - `## Tested`, one to three sentences, names the main thing not checked and every circumvention, dropped protection and changed
     existing test. Up to here: under about 250 words, a plan card not counted.
   - Anything the PR template or a skill does not place higher goes in the fold, before its closing `</details>`: also the preflight output, the
     key-figures table, the retro and the two items below.
   - Every "let op" line of `pnpm meting --trend` and `pnpm leespad`, also named in the message to the owner, who decides. "onbekend" is unknown.
   - Small findings of the review in one list, `## Kleine bevindingen`; they do not go into the loop.
5. **Open it.** When `pr:create` is refused because the branch changes `scripts/`, `rails/` or a host file, follow the step the refusal names: in the cloud
   the MCP tool, locally one terminal command for the owner. A GitHub form that is not on the card: add it as a row in this PR when it fits the topic,
   otherwise write a signal line `missing recipe`.
6. **Lesson step, before the first wait.** Read `lessons.md` when one of these occurred: a third CI round, an owner correction, a blocking review finding with
   `Leerpunt: ja`, a second failed attempt, a missing recipe, a step that cost much and caught nothing, code that could be much shorter or faster, a gap in a protection,
   a risk of data loss, an app that needs a workaround or an extension point, `--take-kit`, a skill proposal, or an answer other than "nothing" to the closing question of `cleanup.md`. Keep each that may be public as a `- signal:` line in the body file, not yet in the
   PR; a signal from a later round joins it.
7. **Wait** with one `pnpm pr:verify <nr> --watch` in the foreground, with the longest time limit the tool allows; if that runs out, run it again. Its green
   result is the evidence for that head SHA. Verify again only after a new commit or a rerun job. If the platform wakes the session on CI events, end the turn instead and run `pnpm pr:verify <nr>` at each wake.
   Follow the PR in one way, never both: with a subscription no `--watch`, one own check-in for a CI that stays silent, and unsubscribe when the work on the PR
   is done. No other wait command: only this script checks the SHA, branch and origin of the check. pnpm does not start, or the worktree refuses despite equal
   head SHAs: `docs/operations/agent-doorloop.md`, "When pr:verify does not start or the worktree refuses". In the cloud, when the worktree demonstrably
   cannot reach the head, the check stays mandatory: `pnpm pr:verify <nr> --zonder-werkmap` counts as evidence; state that in the PR.
8. **Red:** `pnpm pr:log <nr>` shows per red job the cause with its `file:line`. If that does not work: the rows "Red jobs of a run" and "Log of a job" of the card. Fix the cause
   (skill `debug`), commit, push and wait again. No fixed number of rounds; stop at the same error three times in a row, or a gate path that must change.
9. **Review again.** Every review gets the path of `node scripts/kit/reviewpakket.mjs --route "<route>: <reason>" [--sinds <reviewer-sha>]`, on full also
   the brief, and the three opening lines when the PR has them. On ultra two extra readers go first, and a question of the reviewer is answered in the PR with evidence:
   `.claude/review/README.md`. Every finding gets one line in the PR: `fixed`, `partly` or `not`, with the cause. The route goes up when the work turns out heavier, never down. After a fix, after bringing in
   `main` and after a commit with only a roadmap tick the reviewer looks only at the difference: `git diff <reviewer-sha>..HEAD`, per blocking finding
   resolved or not (exceptions: `docs/operations/review-checklists.md`, "Way of working"). Something still unresolved: a fresh developer, one effort level
   higher, gets only the open findings, the spec with its ACs or the brief, and the branch; their fix gets such a review again. Still open then: stop and put
   one bundled decision to the owner.
10. **Built.** `gebouwd` follows from the AC coverage; nobody writes a status line. If the PR builds the spec completely and the spec names a roadmap item, set
    the roadmap tick with a test path or check name in a normal commit, also before opening. There is no separate status PR.
11. **After green.** Put the table of `pnpm meting --pr-tabel --branch <branch>` in the description. Fill `## Retro` with the output of
    `node scripts/kit/retro.mjs --branch <branch>`, not from memory, at the end of the session: the metrics are local. Replace its signal placeholder by the
    `- signal:` lines from the body file and every other `[fill in]` by an answer ("nothing" is a good answer).

A PR that never lands (the task says so) stops here: keep the draft, no landing or cleanup, but do the lesson step and the retro, and report the PR number, head SHA, CI and
review rounds and the output the task asks for.
