---
status: approved # #428
namespace: reviewer-opties
---

# Role gate: fixed options for all reviewer commands

## Goal

The reviewer commands outside the read list of [rolhek-lezen](rolhek-lezen.md) also get a fixed option list, so that the reviewer does not write or load other code through an option. The review of main on 2 November 2026 found that for `pnpm check|test|gate`, `git diff|log|show|status`, `gh pr view|diff|checks` and `feiten.mjs` only the head was checked. As a result `pnpm test:unit --outputFile=<pad>` wrote a file, `-u` rewrote snapshots, `--config` loaded other code and `gh pr view --jq env` showed tokens from the environment. For those commands this spec replaces the sentence "stay as they are" from rolhek-lezen/AC-3; the rest of rolhek-lezen still applies.

Revised 2026-12-23 ([github-route](github-route.md) AC-16): `gh pr view|diff|checks` lapse in every AC below. They are refused for every role with the `gh api` or `git diff` row that replaces them.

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
  - `git diff`: flags `--stat --shortstat --numstat --name-only --name-status --no-color -w --ignore-all-space --cached --staged --merge-base`;
  - `git log`: the same diff flags plus `--oneline -p --patch --no-merges --merges --first-parent --reverse --graph --decorate --follow` and `-<n>`, with a value `-n --max-count --since --until --author --grep`;
  - `git show`: the diff flags plus `--oneline --no-patch -s`;
  - `git status`: `--short -s --porcelain -b --branch`;
  - `gh pr view [<nr>]`: flag `--comments`, with a value `--json --jq`; `gh pr diff [<nr>]`: `--name-only --patch`; `gh pr checks [<nr>]`: flag `--required`, with a value `--json --jq`; the number is optional; `--jq` only with paths (`.title`, `.a.b,.c`), no jq functions such as `env`;
  - `node scripts/kit/feiten.mjs`: sections as loose words, flags `--alle --json`. Test: `test/hooks/rolhek-reviewer-opties.test.ts`
- **reviewer-opties/AC-2** — For the pnpm and git commands of AC-1 and for `git ls-files`, only paths come after `--`: a word with a leading `-` is refused, because pnpm passes it to the script and the script can read it as an option (`pnpm test:unit -- --outputFile x`, `pnpm check:new-resource -- --bewaar`). Test: `test/hooks/rolhek-reviewer-opties.test.ts`
- **reviewer-opties/AC-3** — A loose word of the reviewer (ref, path, PR number, section; also for the read list of rolhek-lezen/AC-1) may contain `~` and `^` next to the characters of a value (`HEAD~1`, `HEAD^:pad`), but does not start with `/` or `~` and has no path segment `..`. That keeps every path inside the repository, also after `--`: `git diff /dev/null .env` and `git diff ~/.config/gh/hosts.yml /dev/null` (implicitly `--no-index`) are refused, because they show files outside the read rules. Test: `test/hooks/rolhek-reviewer-opties.test.ts`
- **reviewer-opties/AC-4** — The normal review stays without a refusal: `git diff origin/main...HEAD` (also with `--stat` and `--name-only … -- <pad>`), `git log --oneline -n 20`, `git log -5`, `git show HEAD:<pad>`, `git status --short`, `gh pr view <nr> --json body --jq .body`, `gh pr view <nr> --comments`, `gh pr diff <nr> --name-only`, `gh pr checks <nr>` and `node scripts/kit/feiten.mjs gates specs fase|hoofdstuk <n>|adr --alle`. All existing role gate tests stay green unchanged, also the false-positive tests (`pnpm test`, `gh pr view` without a number, `git log <branch>`). Test: `test/hooks/rolhek-reviewer-opties.test.ts`
- **reviewer-opties/AC-5** — A refused command from AC-1 gives a message that names the allowed options, as in rolhek-lezen/AC-3. Test: `test/hooks/rolhek-reviewer-opties.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| `pnpm test:unit --outputFile=<pad>`, `-u`, `--update-snapshots`, `--config <x>`, `pnpm check:<naam> --fix` | refused | n/a |
| `git diff --ext-diff`, `git show --textconv`, `git log --format=…` | refused (not in the list; `%` is not a valid character) | n/a |
| `gh pr view <nr> --web`, `-R <repo>`, `--jq env` | refused | n/a |
| `pnpm testx` or another unknown script | refused | n/a |
| `git diff /pad/a /pad/b`, `git diff /dev/null .env`, `git show HEAD:../x` | refused (AC-3: path outside the repository) | n/a |

## Also affects

`rails/hooks/lib/rolhek.mjs` (`REVIEWER_COMMANDS`, `readArgsAllowed`), `test/hooks/rolhek-reviewer-opties.test.ts` (new), framework R-ROLE-04, [rolhek-lezen](rolhek-lezen.md) AC-3.

## Out of scope

Main session, developer and tester; the commands and options of the read list of rolhek-lezen/AC-1 (only the character rule of AC-3 and AC-2 for `git ls-files` also apply there); `git grep`, `git blame`, `pnpm lint`, `pnpm ratchet` and pipes for the reviewer.

## Test plan

Table tests per command: the refusals from the edge cases and AC-2, and the normal review from AC-4. Every negative test fails on the current code (R-PRIN-04).

## Open questions

None. Trigger (ADR 0064 point 7): finding R1 of the review of main on 2 November 2026, accepted by the owner in the project thread; no separate lesson. Rolhek-lezen stays unchanged (a built spec changes only in a PR with code, and that is critical here); for the commands of AC-1 this spec takes precedence.
