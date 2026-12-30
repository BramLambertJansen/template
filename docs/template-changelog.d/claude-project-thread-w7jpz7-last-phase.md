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
- Rename what you set in your shell profile; an old name is ignored without a message: `GATE_WEINIG_GEHEUGEN` is
  `GATE_LOW_MEMORY`, `KIT_MELDING=uit` is `KIT_NOTIFY=off`, and `METING_DIR`, `METING_GH` and `METING_GH_TIMEOUT_MS` start
  with `METRICS_`.
- `pnpm meting` is `pnpm metrics` and `pnpm leespad` is `pnpm reading-path`, if an own script still starts them.
- Does your app have `.claude/gates.app.json`? Change it in the same update, or its checks stop: `paden` is `paths`,
  `schrijven` is `write`, `besluit` is `decision`; the values `voorReview`, `altijdVragen`, `eigenaar` and `besluit-pr`
  are `beforeReview`, `alwaysAsk`, `owner` and `decision-pr`. A row for a free path has no `write`.
- In your own specs a Dutch heading, `Toets:`, `(nieuw)`, `(voorbeeld)`, `(vervallen)` and `Vervallen door ADR` count as missing: write
  the English headings of `scripts/kit/templates/spec.md.tmpl`, `Test:`, `(new)`, `(example)`, `(withdrawn)` and
  `Withdrawn by ADR`. Change `sjabloon:` to `template:`: a spec that keeps the old key loses its heading check in silence.
- Change `status: built` to `status: approved` in your own specs, and an old Dutch status word to `proposed`, `approved`,
  `accepted` or `withdrawn`.
- Start your Claude Code sessions again after the update: a running session still has the old hooks.
- Do your sessions run in the cloud? Once the update is on `main`, change the text in the field "Setup script" of the
  environment (a comment line is enough) and start a new session. Until then its tools are in the folder `mise-terugval`,
  which the cage no longer opens, so a command in the cage that needs them fails.
- Update before you file a lesson: the template no longer finds a lesson that an app on an older release writes.
- Delete the measurements in `.git/agent-meting/` from before the update. They hold Dutch words that `pnpm metrics` no longer
  knows, so an old session without a branch would show 0 red CI rounds instead of `unknown`.
