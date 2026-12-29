# 0071 — Role gate in advance only for what the effect check does not see

Status: accepted
Revised: 2026-11-04 (#555): point 2, self-loading paths: what loads code in the sandbox (`denyWrite`), a read list up front
instead of write forms ([0082](0082-zelfladend-sandbox-en-leeslijst.md))

Revised: 2026-11-12 (#705): points 3, 4 and 6: the up-front check is not stripped further, because the effect check is gone (ADR 0091 point 3)

Revised: 2026-11-14 (#714): shortened to what still applies after ADR 0091; the point numbers are unchanged, the old text is in git
Revised: 2026-11-19: references to removed documents point to the successor or are gone (spec vervallen-documenten-weg)
Revised: 2026-11-22: changed by 0106 (deleted, see the line of 2026-12-20) points 1 through 8, point 6: shadow is again a form for a new check, with registry, threshold up front, time limit and mandatory decision; the shadow mode and measurement series of the effect check stay gone
Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision
Revised: 2026-12-20: shadow mode is removed and ADR 0106 deleted ([spec schaduwmodus-weg](../specs/schaduwmodus-weg.md)); the change of 2026-11-22 lapses and point 6 again has no shadow form

Changes, in spec rolhek-lezen AC-2 and AC-5, the `--output` ban (from now on on effect); supplements
[0045](0045-railwerk.md). Threshold: A3 (a check in advance lapses; the control shifts to afterwards) and A4. Worked out in:
[spec rolhek-vooraf](../specs/rolhek-vooraf.md). The shift to afterwards has been reverted (0091).

## Context

When this decision was made, a hook checked after every Bash command of a subagent what really changed (the effect check,
later withdrawn with ADR 0091), and the role gate besides that derived in advance from the shell text which paths a command writes. The plan was to shrink the check
in advance to what the effect check cannot see or does not see in time. The largest part of the role gate (gh, git,
hidden command words, the read list of the reviewer) guards actions outside the worktree and stayed in any case.

The effect check was removed afterwards (0091). With that the shrinking itself lapsed: the path check in advance (`writeTargets` in
`rails/hooks/lib/shell.mjs` and the path rules in `rolhek.mjs`) is the only thing that stops a write action outside the role before
the PR, and it stays. Of this decision the fixed list (point 1), the self-loading paths (point 2) and the corpus (point 5) still apply.

## Decision

1. **The fixed list in advance.** The role gate checks in advance, next to the path check (see point 3):
   write actions on GitHub (review, label, status, merge outside `pnpm pr:merge`, `gh alias`), GitHub and tokens for subagents,
   the lesson rules, git actions with an effect outside the worktree or at the next git call (push to `main`, force push,
   `--no-verify`, `LEFTHOOK=0`, `core.hooksPath`, `git config` except reading, `git -c alias.*`, git environment, `git init` with
   template, new branch only from a fresh `origin/main`), starting a program via an option (`git grep -O`), the tricks that
   circumvent this list (non-literal command words, globs to `gh`, `env -S`, substitutions, wrappers), and the fixed
   read list of the reviewer (rolhek-lezen). Edit, Write and MCP stay checked exactly in advance.
2. **Self-loading paths are closed in advance without the role gate having to know the write form** (changed by 0082).
   A fixed list of self-loading paths, relative to the root of the repository: `.git/**` and what Claude Code, git or pnpm load
   before the next check (`.claude/hooks/` except `.cache/`, `.claude/settings.json`, `lefthook.yml`, `.pnpmfile.cjs`). A
   command that names such a path (as a word, as a redirect target, as an option value such as `--output=` or `-o`, or via a glob that
   according to the shell can match it) is `deny` for every role for `.git/**` (R-ROLE-03), and for the other paths `deny` for a
   subagent and `ask` for the main session. Only a read program from a fixed list or a git subcommand that does not write the worktree
   goes through, both without a redirect and without a write option to such a path. A git subcommand that writes the worktree
   (`checkout`, `switch`, `restore`, `reset`, `stash`, `apply`, `am`, `cherry-pick`, `merge`, `pull`, `rebase`,
   `revert`, `read-tree`, `checkout-index`) is `deny` for a subagent, unless it only names explicit paths outside the list:
   that way no ref, blob or patch can replace a stub. For the main session it is `ask` if it names a self-loading path;
   otherwise it goes through. The list does not grow with new programs.
3. *(withdrawn, see 0091 point 3)* The path check in advance stays: `writeTargets` and the path rules have not been removed.
4. *(withdrawn, see 0091 point 1)* There is no effect check any more, not for the main session either.
5. **The corpus stays.** Every test case that makes a Bash command on a path be refused, asked, reported or let through is a
   row in one corpus (`test/hooks/rolhek-padcorpus-vooraf.test.ts`); it now tests the decision in advance.
6. *(withdrawn, see 0091 points 1 and 3)* The shadow mode and the measurement series are gone with the effect check.

## Alternatives

- **Self-loading files in `sandbox.filesystem.denyWrite`.** Stronger than a text rule, but git runs in the sandbox:
  every `checkout`, `pull` or `merge origin/main` that brings such a file along fails halfway. In `.git` git writes itself
  (`fetch`, `push -u`, `lefthook install`). Hence the text rule of point 2; 0082 later did choose this for part
  of the paths; by now `denyWrite` is empty again (0083 point 1, 0091 point 4).
- **Remove the path check in advance and check afterwards.** The original decision; withdrawn with the effect check (0091).

## Consequences

- What writes no path (starting a program, `curl -K`, `gh` under another name) stays a known gap (R-ROLE-11).
- The false positives of the path check in advance (R-ROLE-11) stay, because the check stays.
