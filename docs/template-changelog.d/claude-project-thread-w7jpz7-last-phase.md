---
kind: changed
---

- The kit reads only English: flags and subcommands of the scripts, keys and values in `.claude/gates.json` and
  `.claude/gates.app.json`, words in specs, ADRs, changelog fragments, lessons and reviewer reports (spec
  `english-conversion-contract`). An old word gives an error that names it, or counts as missing; it never gives a right.
- `status: built` no longer exists: a spec is built when its tests name its criteria.
- The conversion tools, their word table and the plan are gone.

### When updating

- `pnpm new:resource <name> --roles <roles>` takes the roles; `--rollen` is refused.
- Set `GATE_LOW_MEMORY` instead of `GATE_WEINIG_GEHEUGEN` in your shell profile. The old name is ignored.
- Does your app have `.claude/gates.app.json`? Change it in the same update, or its checks stop: `paden` is `paths`,
  `schrijven` is `write`, `besluit` is `decision`; the values `vrij`, `voorReview`, `altijdVragen`, `eigenaar` and
  `besluit-pr` are `free`, `beforeReview`, `alwaysAsk`, `owner` and `decision-pr`.
- Change `status: built` to `status: approved` in your own specs, and an old Dutch status word to `proposed`, `approved`,
  `accepted` or `withdrawn`.
- Start your Claude Code sessions again after the update: a running session still has the old hooks.
- Update before you file a lesson: the template no longer finds a lesson that an app on an older release writes.
- Delete the measurements in `.git/agent-meting/` from before the update. They hold Dutch words that `pnpm metrics` no longer
  knows, so an old session without a branch would show 0 red CI rounds instead of `unknown`.
