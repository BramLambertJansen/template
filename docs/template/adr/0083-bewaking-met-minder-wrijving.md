# 0083 — Safeguards with less friction: commondir out of the sandbox, after-check limited, safety nets per segment

Status: accepted

Revised: 2026-11-06 (#608): punt 2, gewijzigd door [0084](0084-sandbox-afscherming-geen-effect.md): een nacontrole telt een plaatshouder van de sandbox niet, en `pr:verify` slaat een bevestigd afgeschermd pad over.

Revised: 2026-11-09 (#634): punt 3, gewijzigd door [0086](0086-aangehaalde-heredoc-is-geen-substitutie.md): de tekst van een aangehaalde heredoc is geen substitutie voor het vangnet.

Revised: 2026-11-12 (#705): punt 2: de effecttoets is weg (ADR 0091 punt 1)

Revised: 2026-11-14 (#714): ingekort tot wat nog geldt na ADR 0091; de puntnummers zijn ongewijzigd, de oude tekst staat in git
Revised: 2026-11-19: verwijzingen naar verwijderde documenten wijzen naar de opvolger of zijn weg (spec vervallen-documenten-weg)
Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision

Changes [0082](0082-zelfladend-sandbox-en-leeslijst.md) points 2 and 4.
Threshold: A3 (a boundary of the operating system lapses and a safety net gets narrower) and A4. Trigger: report from the
owner (5 November 2026) that git, commit and push, the sandbox and the subagents fail one after another ("lopende band"), also when starting up
a new app; lessons #553, #582, #583 and #587. Worked out in:
[spec rolhek-vooraf](../specs/rolhek-vooraf.md) rolhek-vooraf/AC-2 and rolhek-vooraf/AC-3.

## Context

Three layers of the safeguards are each defensible on their own, but together give more false reports than real ones. Measured on
5 November 2026, in one diagnosis session of about twenty Bash calls in the main checkout and in a worktree:

- **`./.git/commondir` in `denyWrite` (0082 point 2).** The file does not exist in a main checkout; the sandbox masks it
  with `/dev/null`, and every git command in Bash fails, `gh` too, and `feiten.mjs pad` cannot read the safeguards. In a
  linked worktree `status`, `log` and `commit` work, but `git fetch` and `git worktree list` fail there too: they walk
  all worktrees and read `.git/commondir` of the main checkout. The prescribed start form
  (`git fetch origin main && git switch …`) therefore also fails in a worktree; a fresh branch was only possible through the tool
  `EnterWorktree`, outside the sandbox. The sandbox itself failed once with `bwrap: Can't get type of source
  .git/commondir: No such file or directory`. And in a worktree the mask protects nothing: the `settings.json` and `hooks`
  of the worktree are read-only there through Claude Code itself, but the shared `.git` of the main checkout, with
  `config`, `hooks` and the place of `commondir`, is in the write list of the sandbox. The worktree route thus trades a
  broken git for an unguarded `.git`. In the trial app the rule had already been removed from the settings, uncommitted.
  The risk the rule covered: the git that Claude Code itself runs outside the sandbox reads the config from a planted
  `.git/commondir` (0082 point 4; measured in `claude -p`, Claude Code 2.1.318, not interactive). That version turned off on every
  call `core.fsmonitor`, `core.hooksPath` and `hook.*.enabled`; the rest of the config not. Planting needs a
  write action in `.git`: a literal path the role gate refuses beforehand for every role, a composed name (`node -e`)
  it does not see.
- **The after-check of the effect check.** Everything that changed after a subagent was attributed to it: work of
  the main session in another worktree, the anchor of the stub loader, a merge by the owner in their own terminal. That
  test has since been removed entirely (0091).
- **The safety nets beforehand.** Five of the twenty calls the role gate refused. One rightly (a new branch without
  `fetch`), four wrongly, all of them read commands: `cd $TMPDIR` next to `gh issue list` in another segment, braces
  with a comma between quotes, a jq filter with a character that `globForGh` turns into an invalid expression, and
  a for loop with `echo "$d"` (lessons #583 and #587). The workarounds themselves cost more hook runs and reports.

## Decision

1. **`./.git/commondir` goes out of `denyWrite`.** The sandbox protects only a path that exists; a path that does not exist
   becomes a mask that breaks git. In its place comes a check in the stub loader, before the first git call of every
   hook: if `.git` is a folder and `.git/commondir` exists (a main checkout never has that file), the hook makes no
   git call, renames the file to a name git does not track and blocks where the event can. The
   renaming is a deliberate exception to "the hook restores nothing": a planted `commondir` is not a change to the
   repo but a redirection of git itself, and moving it away closes the window in which the git of Claude Code would read the planted config.
   The role gate keeps `.git/**` closed beforehand.
   The residual risk, named and accepted: (a) between the planting and the next hook the git of Claude Code itself
   (at start, resume or compaction) can read the planted config; which parts of it that version renders harmless has only been
   measured in `claude -p` and can differ per version; (b) the role gate beforehand sees only a literal path, and since 0091 nothing checks afterwards;
   (c) in a worktree `.git` is a file, there the check does
   nothing and the protection of the `commondir` of the worktree depends on the read-only mount that Claude Code itself
   makes. That is less than the mask promised, and more than the mask gave: in a worktree, where the mask drove everyone,
   all of `.git` was writable.
   The worktree stays permitted, not mandatory. The start form stays that of #586: `git fetch origin main && git switch
   --no-track -c <naam> origin/main`, because `.git/config` is read-only in the main checkout through Claude Code itself and
   without `--no-track` git aborts after updating the files, before HEAD moves. The SessionStart message and the
   fresh-main message name that form, the same in every worktree, without `EnterWorktree`. Of the parked build on
   `fix/worktree-meldingen-553` the cases about `--no-track` remain usable; the distinction main checkout/worktree
   lapses.
2. *(withdrawn, see 0091 point 1)* The effect check and its after-check no longer exist.
3. **A safety net beforehand tests per segment and only what the shell really expands.** A variable word next to a
   gh subcommand counts only within the same segment. A glob, brace expansion or POSIX class does not count between single or
   double quotes (`$` and backtick between double quotes keep counting), and a pattern that is not a
   valid class is not a glob (bash takes it literally) and gives no internal error. A word that starts with `$TMPDIR/`
   is literal, as the read list already does. The list of accepted false positives shrinks along.
4. *(withdrawn: the three build PRs are merged, the effect check from point 2 was removed afterwards, see 0091)*

## Alternatives

- **Keeping `./.git/commondir` in `denyWrite` and making the worktree mandatory (0082 point 2).** Measured on 5 November: `fetch`
  and `worktree list` also fail in the worktree, the shared `.git` is writable there, and a fresh branch is only possible
  through a tool outside the sandbox.
- **A real `.git/commondir` in the main checkout.** Withdrawn (0082 point 2): the sandbox masks and deletes it.
- **`GIT_COMMON_DIR` in every hook (S0 from 0082).** Protects the hooks, not the git of Claude Code; the check of
  point 1 does the same without environment, and removes the file instead of working around it.
- **Only blocking, not renaming.** Then the planted file stays until the owner removes it, and the
  git of Claude Code reads the config at every start, resume and compaction.
- **Turning off the effect check.** Rejected then; chosen after all later, because the false reports remained (0091).
- **Accepting the false positives beforehand (0063).** Four refusals per turn on read commands make the prescribed
  way of reading unusable, and every workaround costs more hook runs than the refusal saves.

## Consequences

- Git and `gh` work again in the main checkout, also when starting up a new app; `feiten.mjs pad` reads the safeguards.
- The residual risk of point 1 is named; the spec gets a test that a planted `.git/commondir` is moved away by every hook,
  without a git call, with a block where the event knows one.
- The writable shared `.git` in a worktree is a separate lesson, outside this decision.
