# 72: Failed commands in the friction table

**What to build:** nothing. The idea was that the retro shows which command forms fail repeatedly, so a fix rests on counts and not on what an agent remembers.

**Blocked by:** None

**Lands:** n/a, nothing is built

**Status:** stopped on 25 December 2026 at its first step: the counts of five real sessions do not show what to fix

**Source:** D28, D50; ADR 0127 point 7

- [x] First look at the counts of a few real sessions. When they name nothing useful, the ticket stops there and says so
- [ ] Not built: `frictie.mjs` counts failed calls (`PostToolUseFailure`) per command prefix, next to the refusals
- [ ] Not built: test and check commands are left out, with a test per side
- [ ] Not built: the spec `frictie` follows

## What the counts showed

Counted on 25 December 2026 in the transcripts of five cloud sessions of 21 to 23 December: the lite session whole, of the other four only the last part.
Bash calls are grouped as the event log does it (`bashSleutel` in `rails/hooks/lib/meting.mjs`), other tools by their name. "Refused" is the role gate.
Two calls of the full run never ran, because nobody answered their approval; they are in the 88 calls, but not under refused or failed.

| Session | Calls | Refused | Failed | Same key failed twice or more |
|---|---|---|---|---|
| lite run | 138 | 1 | 5 | `pnpm` 2 |
| full run | 88 | 1 | 3 | none |
| ultra run | 112 | 5 | 8 | `gh api` 3, `pnpm check:budget` 2 |
| ticket session A | 97 | 4 | 1 | none |
| ticket session B | 147 | 2 | 6 | `grep` 2 |
| Total | 582 | 13 | 23 | 4 rows |

What the four rows would have told us:

- `gh api` 3: the option `--output`, which does not exist, on three calls to save a job log. A real problem, but the row names only `gh api`.
- `pnpm check:budget` 2: a red check, so the ticket would have left it out.
- `pnpm` 2: a test and a `ratchet` that ended red, called with `pnpm -C <dir>`. The key keeps only `pnpm`, so the rule "leave checks out" cannot recognize them.
- `grep` 2: a missing file, both times because the role gate had refused the command that had to write it. The friction table counts those refusals already.

The other 14: eight normal answers (a merge conflict, a red check, a wait that ran out of time), four one-off mistakes, and `git branch -m` once in the full and
once in the ultra run, with the same error. That repeat shows in no table, because the table counts per branch.

**What reading the errors did find.** Two gaps, not fixed here:

- Saving a job log. The row "Log of a job" on `docs/operations/recepten.md`, the spec `github-route` and the message of the role gate for a refused `pr:log` say to save the
  log under `$TMPDIR`, but the gate refuses the redirect that needs. Two sessions tried it, one then also `--output`. What works: the Bash tool saves long output itself.
  The three places change together in one PR; the message is in `rails/hooks/lib/rolhek.mjs`, so that PR is ultra. `starter/.claude/repo.md` gives the same advice; check it then.
- `docs/operations/agent-doorloop.md` says `git branch -m` has not been measured. In both runs it ended with exit code 128, and git reported that the branch was renamed.

**Why the count does not help.** Both came from the error text, not from the number. The event log leaves arguments and error text out on purpose, because they can
hold a secret, so every row would send an agent to the transcript, where the errors can be read without a count.

**What stays.** The refusals per rule, and the signal lines in the retro, where an agent names the command that went wrong; `skill-sharpen` finds the ones that come
back. Look at this again only when signal lines keep naming failed commands and nobody can say how often.
