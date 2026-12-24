---
status: approved # #428
namespace: reviewer-opties
---

# Role gate: fixed options for all reviewer commands

## Goal

The reviewer commands outside the read list of [rolhek-lezen](rolhek-lezen.md) also get a fixed option list, so that the reviewer does not write or load other code through an option. The review of main on 2 November 2026 found that for `pnpm check|test|gate`, `git diff|log|show|status`, `gh pr view|diff|checks` and `feiten.mjs` only the head was checked. As a result `pnpm test:unit --outputFile=<pad>` wrote a file, `-u` rewrote snapshots, `--config` loaded other code and `gh pr view --jq env` showed tokens from the environment. For those commands this spec replaces the sentence "stay as they are" from rolhek-lezen/AC-3; the rest of rolhek-lezen still applies.

Revised 2026-12-23 ([github-route](github-route.md) AC-16): `gh pr view|diff|checks` lapse in every AC below. They are refused for every role with the `gh api` or `git diff` row that replaces them.

Revised 2026-12-24 (follow-up of [external-plugins](external-plugins.md)): `git diff` also takes the bare flags `--no-ext-diff`, `-M` and `--relative` (AC-1, AC-6 to AC-8). The agents of the plugin `claude-security` are unknown subagents, so they get the reviewer's list (R-ROLE-02); their fixed `git diff` form was refused, and the scan report was stamped `unverified`. Route: ultra (role gate); the owner merges.

## Roles and who sees what

n/a — the role gate (`rails/hooks/lib/rolhek.mjs`), role reviewer; no app users.

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no routes.

## Integration

n/a — no external service.

## Copy the shape of

- `rails/hooks/lib/rolhek.mjs` — `REVIEWER_READS` and `readArgsAllowed` (the read list of rolhek-lezen/AC-1)

## Reuse and UX

n/a — no UI. The refusal message names the allowed options, as in rolhek-lezen/AC-3.

## Acceptance criteria

- **reviewer-opties/AC-1** — For the reviewer the rules of rolhek-lezen/AC-1 (an option with a value takes the next word; every other word with a leading `-` that is not in the list, also attached or in a cluster, is refused; a value consists of `[A-Za-z0-9_./,:-]`) also apply to:
  - `pnpm check:<naam>`, `pnpm test:unit|db|e2e`, `pnpm gate:fast|slow`: no options; loose words are test filters or paths (`pnpm test` also stays allowed: an existing test asserts that; the script does not exist, so pnpm fails by itself);
  - `git diff`: flags `--stat --shortstat --numstat --name-only --name-status --no-color -w --ignore-all-space --cached --staged --merge-base`, and for `git diff` alone, not for `git log` or `git show`, the bare flags `--no-ext-diff -M --relative` (AC-6 to AC-8);
  - `git log`: the same diff flags plus `--oneline -p --patch --no-merges --merges --first-parent --reverse --graph --decorate --follow` and `-<n>`, with a value `-n --max-count --since --until --author --grep`;
  - `git show`: the diff flags plus `--oneline --no-patch -s`;
  - `git status`: `--short -s --porcelain -b --branch`;
  - `gh pr view [<nr>]`: flag `--comments`, with a value `--json --jq`; `gh pr diff [<nr>]`: `--name-only --patch`; `gh pr checks [<nr>]`: flag `--required`, with a value `--json --jq`; the number is optional; `--jq` only with paths (`.title`, `.a.b,.c`), no jq functions such as `env`;
  - `node scripts/kit/feiten.mjs`: sections as loose words, flags `--alle --json`. Test: `test/hooks/rolhek-reviewer-opties.test.ts`
- **reviewer-opties/AC-2** — For the pnpm and git commands of AC-1 and for `git ls-files`, only paths come after `--`: a word with a leading `-` is refused, because pnpm passes it to the script and the script can read it as an option (`pnpm test:unit -- --outputFile x`, `pnpm check:new-resource -- --bewaar`). Test: `test/hooks/rolhek-reviewer-opties.test.ts`
- **reviewer-opties/AC-3** — A loose word of the reviewer (ref, path, PR number, section; also for the read list of rolhek-lezen/AC-1) may contain `~` and `^` next to the characters of a value (`HEAD~1`, `HEAD^:pad`), but does not start with `/` or `~` and has no path segment `..`. That keeps every path inside the repository, also after `--`: `git diff /dev/null .env` and `git diff ~/.config/gh/hosts.yml /dev/null` (implicitly `--no-index`) are refused, because they show files outside the read rules. Test: `test/hooks/rolhek-reviewer-opties.test.ts`
- **reviewer-opties/AC-4** — The normal review stays without a refusal: `git diff origin/main...HEAD` (also with `--stat` and `--name-only … -- <pad>`), `git log --oneline -n 20`, `git log -5`, `git show HEAD:<pad>`, `git status --short`, `gh pr view <nr> --json body --jq .body`, `gh pr view <nr> --comments`, `gh pr diff <nr> --name-only`, `gh pr checks <nr>` and `node scripts/kit/feiten.mjs gates specs fase|hoofdstuk <n>|adr --alle`. All existing role gate tests stay green unchanged, also the false-positive tests (`pnpm test`, `gh pr view` without a number, `git log <branch>`). Test: `test/hooks/rolhek-reviewer-opties.test.ts`
- **reviewer-opties/AC-5** — A refused command from AC-1 gives a message that names the allowed options, as in rolhek-lezen/AC-3. Test: `test/hooks/rolhek-reviewer-opties.test.ts`
- **reviewer-opties/AC-6** — Given the reviewer or an unknown subagent, when it runs `git diff --no-ext-diff --no-color -M --relative '<sha>..<sha>'` with two full SHAs, then the role gate allows it, without a question: as it stands, with `--stat` added, with `-- db src docs` at the end, and with both; also `git diff --no-ext-diff --no-color -M --name-only --relative '<sha>..<sha>'`, which the plugin sends without a file list. Test: `test/hooks/rolhek-reviewer-opties.test.ts`
- **reviewer-opties/AC-7** — Given the form of AC-6, when one of `-M50%`, `-Mx`, `--relative=src`, `--ext-diff`, `--textconv`, `--no-index`, `-C`, `--output=x` or `--output x` is added before the range, then the role gate refuses it. Test: `test/hooks/rolhek-reviewer-opties.test.ts`
- **reviewer-opties/AC-8** — Given `git log HEAD` and `git show HEAD`, which are allowed, when one of `--no-ext-diff`, `-M` or `--relative` is added, then the role gate refuses each of the six commands. Test: `test/hooks/rolhek-reviewer-opties.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| `pnpm test:unit --outputFile=<pad>`, `-u`, `--update-snapshots`, `--config <x>`, `pnpm check:<naam> --fix` | refused | n/a |
| `git diff --ext-diff`, `git show --textconv`, `git log --format=…` | refused (not in the list; `%` is not a valid character) | n/a |
| `gh pr view <nr> --web`, `-R <repo>`, `--jq env` | refused | n/a |
| `pnpm testx` or another unknown script | refused | n/a |
| `git diff /pad/a /pad/b`, `git diff /dev/null .env`, `git show HEAD:../x` | refused (AC-3: path outside the repository) | n/a |
| `git diff … -- ':(literal)src/x.ts'` (the plugin splits a change of more than about 25 files), `git show --first-parent --no-ext-diff …` (it reads the whole history) | refused, as now (AC-3: `(` is not a valid character; AC-8); not seen in the trial of 24 December 2026. The report of a split change then says `Researchers: x of y` with x below y, also when its stamp is verified; `docs/ENVIRONMENT.md` says that this counts as not read | n/a |
| `git -C '<root>' diff --no-textconv --submodule=short --no-ext-diff …` (the plugin's form when it does not run from the root of the worktree) | refused, as now: `--no-textconv` and `--submodule=short` are not in the list; the report can then still say `unverified` | n/a |
| `git diff --relative` in a subfolder | allowed; git leaves out changes outside that folder and does not say so. Start a review or scan from the root of the worktree; `docs/ENVIRONMENT.md` says so for the scan | n/a |

## Also affects

`rails/hooks/lib/rolhek.mjs` (`REVIEWER_COMMANDS`, `readArgsAllowed`), `test/hooks/rolhek-reviewer-opties.test.ts` (new), framework R-ROLE-04, [rolhek-lezen](rolhek-lezen.md) AC-3.

For AC-6 to AC-8: `docs/ENVIRONMENT.md` (`## Plugins from others`), [external-plugins](external-plugins.md), a fragment in `docs/template-changelog.d/`, and the line "Left:" in ticket 90 (`docs/plans/backlog/framework-refactor-tickets/90-external-plugins.md`). R-ROLE-04 refers to this spec and names no option, R-ROLE-10 excepts read forms (ADR 0099), and R-ROLE-11 lists no false positive on `git diff`: the framework does not change.

Why the three flags are safe: `--no-ext-diff` stops git from starting a diff program from its configuration, so it takes a right away; `-M` only shows a move as a rename; `--relative` only leaves out changes outside the current folder and shortens the paths to it. None takes the next word as its value, writes a file or reads outside the repository.

## Out of scope

Main session, developer and tester; the commands and options of the read list of rolhek-lezen/AC-1 (only the character rule of AC-3 and AC-2 for `git ls-files` also apply there); `git grep`, `git blame`, `pnpm lint`, `pnpm ratchet` and pipes for the reviewer.

## Test plan

Table tests per command: the refusals from the edge cases and AC-2, and the normal review from AC-4. Every negative test fails on the current code (R-PRIN-04).

AC-6 to AC-8 (24 December 2026), as new cases; the existing cases stay unchanged:

- AC-6 fails on the current code. AC-7 and AC-8 already pass there, because they guard what must stay refused. Show once that they can fail: AC-8 with the three flags in `GIT_DIFF_FLAGS` instead of only in the `git diff` row, AC-7 with a check on the start of the word (the attached values) and with the other options added to the `git diff` row. For the unknown subagent AC-6 uses the real name `claude-security:scan-researcher`.
- PR step, before the merge: one trial scan with `claude-security` (about $3) on a copy with this role gate active and one planted fault. Expected: no refused `git diff` in the session, and a report without the stamp `unverified`. If the stamp stays, name the cause in the PR and correct the text in `docs/ENVIRONMENT.md` first.

## Open questions

AC-6 to AC-8: none. Trigger (ADR 0099 point 1): lesson #1721, the refusal in the trial scan of 24 December 2026.

AC-1 to AC-5: none. Trigger (ADR 0064 point 7): finding R1 of the review of main on 2 November 2026, accepted by the owner in the project thread; no separate lesson. Rolhek-lezen stays unchanged (a built spec changes only in a PR with code, and that is critical here); for the commands of AC-1 this spec takes precedence.
