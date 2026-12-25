# 72: Failed commands in the friction table

**What to build:** nothing. The idea was that the retro shows which command forms fail repeatedly, so a fix rests on counts and not on what an agent remembers.

**Blocked by:** None

**Lands:** n/a, nothing is built

**Status:** stopped on 25 December 2026 at its first step: the counts of five real sessions name nothing useful

**Source:** D28, D50; ADR 0127 point 7

- [x] First look at the counts of a few real sessions. When they name nothing useful, the ticket stops there and says so
- [ ] Not built: `frictie.mjs` counts failed calls (`PostToolUseFailure`) per command prefix, next to the refusals
- [ ] Not built: test and check commands are left out, with a test per side
- [ ] Not built: the spec `frictie` follows

## What the counts showed

Counted on 25 December 2026 in the transcripts of five cloud sessions of 21 to 23 December, with the key function of the event log (`bashSleutel` in
`rails/hooks/lib/meting.mjs`). One lite session is read whole; of two full or ultra runs and two ordinary ticket sessions only the last part.

| Session | Calls | Refused | Failed | Same key failed twice or more |
|---|---|---|---|---|
| lite run (whole) | 138 | 1 | 5 | `pnpm` 2 |
| full run | 88 | 2 | 4 | none |
| ultra run | 112 | 7 | 6 | `gh api` 3 |
| ticket session A | 97 | 4 | 1 | none |
| ticket session B | 147 | 2 | 6 | `grep` 2 |
| Total | 582 | 16 | 22 | 3 rows |

None of the three rows points at something to fix:

- `gh api` 3: the same unknown option `--output` on three calls. The right form is already on `docs/operations/recepten.md` ("Log of a job"), and
  the row does not show that the option was the cause.
- `pnpm` 2: a red test and a red `ratchet`, called with `pnpm -C <dir>`. The key keeps only `pnpm`, so the rule "leave tests out" cannot recognize them.
- `grep` 2: a missing file, both times because the role gate had refused the command that had to write it. The friction table counts those refusals already.

Most of the other failures are normal answers: a merge conflict, a red check, a wait that ran out of time.

**Why not store more.** The cause is only in the arguments and the error text. The event log leaves those out on purpose, because they can hold a secret.

**What stays.** The refusals per rule, and the signal lines in the retro, where an agent names the wrong form with its cause. Two PRs with the same signal are
found by `skill-sharpen`. Look at this again only when signal lines keep naming command forms that failed and nobody can say how often.
