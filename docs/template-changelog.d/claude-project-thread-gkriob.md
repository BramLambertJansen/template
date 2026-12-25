---
soort: opgelost
---

- The advice for reading a CI job log no longer asks to save it under `$TMPDIR`, which needs a redirect the role gate refuses: a long log is read
  from the file the Bash tool saves (spec `github-route` AC-25; the card row "Log of a job" in `docs/operations/recepten.md` and the refusal of
  `pnpm pr:log` in `rails/hooks/lib/rolhek.mjs`).
