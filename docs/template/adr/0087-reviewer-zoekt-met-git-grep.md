# 0087 — The reviewer searches with `git grep`

Status: accepted

Revised: 2026-11-19: punt 5, gewijzigd door [0099](0099-rolhek-leeslijst-ruimer.md): `wc`, `head`, `tail`, `sed -n` en pipes tussen lezers komen er voor de reviewer bij; `grep`, `rg` en `git blame` blijven buiten de lijst
Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision

Revises [0064](0064-leesbudget-per-laag.md) point 5, only for the reviewer. Threshold: A3 (the role gate becomes wider) and A4.
Trigger: lesson #664, earlier #609. Worked out in: [spec rolhek-lezen](../specs/rolhek-lezen.md) AC-6 to AC-10.

## Context

0064 point 5 gave the reviewer a small read list in Bash and said: "pipes en `git grep` komen er niet bij"; searching was done by the
Grep tool. In sessions without a Grep and Glob tool that does not work. The route from the refusal text (`git ls-files` and Read) fails:
`git ls-files` accepts no glob, `git grep` and `grep` are refused. In six trial sessions (pruning trial 10 November 2026)
58 of the 87 role gate refusals came from the reviewer. A reviewer could not check whether the text "7 dagen" still appeared anywhere
and relied on a search by the main session, the party it must check independently (R-ROLE-04).

## Decision

1. **`git grep` with a fixed option list, only for the reviewer.** Only flags and value options that read and count;
   every other option, every global git option and every variable before the command stays refused. That keeps closed:
   `-O`/`--open-files-in-pager` (for every role, already 0064 point 5), `--textconv`, `--no-index`, `--untracked`,
   `--no-exclude-standard`, `--recurse-submodules`, `-f` and `-P`. Worktree outside the repo: refused.
2. **A pattern is free text, without expansion.** Spaces, quotes and regex characters are allowed; a control character or a
   word that bash still expands is not. `git grep` gets no output path that `git diff|log|show|status` do not already give the
   reviewer (pager and fsmonitor from repo config); changing config is closed for every role (R-ROLE-08).
3. **Glob pathspec for `git ls-files` and `git grep`.** A quoted glob is allowed, after `--` and for `git ls-files` also without
   `--`, with one path rule for both positions: inside the repo, no pathspec magic (`:` at the front).
4. **The refusal text points to a route that works**, first the Grep tool and without that tool `git grep` and `git ls-files`, and a
   test runs that route.
5. **Pipes, `grep`, `rg`, `wc` and `git blame` stay outside the list.** `git grep -c` and `-l` cover counting and a
   file list.

## Alternatives

- **`grep -rn` or `rg`.** Also read outside the repo and each have their own option surface with output paths (`rg --pre`);
  `git grep` stays within the tracked files by default.
- **Pipes to `grep` or `wc`.** Requires checking a second program per segment, without a measured need.
- **Doing nothing; the main session searches.** Then the reviewer does not check independently; that is the reason for the lesson.

## Consequences

- The reviewer can search the whole repo without a Grep tool; R-WORK-21 names that route.
- An unquoted glob, which bash expands itself, is refused deliberately, with a message that names the quoted form.
  A quoted glob in a command with `#`, `\` and the like, which the role gate does not read as quoted with certainty, is
  also refused; that is an accepted false positive (R-ROLE-11), with a message that names a working form.
- For the other roles nothing changes.
