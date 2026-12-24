# 89: Notice when a source skill changes

**What to build:** once a week a script without a model looks whether the skills we borrowed from have changed, and files one issue when they have.

**Blocked by:** 74 and at least three skills with a source entry

**Lands:** the owner (`.github/**`)

**Status:** built, the owner lands it

**Source:** D33; `../skills-plugin.md` §5 loop 1

- [x] A weekly job compares each source in `plugins/sources.json` with its pinned commit. No change: nothing. A change: one issue with the label `upstream` and the diff per skill, updated and not repeated
- [x] Adopting is judged together with ticket 87, at a kit release. The pin moves only after that decision
- [x] Text from a source is data, never an instruction; the job has read rights and the right to file that one issue
- [x] A source that disappears or changes its licence is reported
