---
kind: added
---

- `pnpm kit:update template-v<x.y.z> --apply` now stores the text for the PR of the update beside the branch, as `refs/kit-update-text/<tag>`: `pr.md` (the part "When updating" of each newer release, what was chosen, and the files of the app that the kit changed) and `seed-files.diff`. The last lines of its output name both. Text from a release or from the app stands in a block and loses its meaning for GitHub. In an app, "Updating the kit" in `docs/landing-boundary.md` says to open the PR with that text (spec `kit-update-text`).

### When updating

- Nothing to do.
