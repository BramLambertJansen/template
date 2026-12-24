---
soort: toegevoegd
---

- An app adds its own rules in `CLAUDE.app.md` and extends any kit skill or agent in `docs/app-skills/<name>.md`, without editing a kit file, so a kit update never
  overwrites them (spec app-extensions; form in `starter/docs/app-skills/_template.md`). They add or make stricter and never loosen a rule of the kit. The kit's own
  additions to `CLAUDE.md` moved to `CLAUDE.kit.md`. In an app the owner lands every change to `AGENTS.md`, a `CLAUDE*.md` file or `docs/app-skills/`.
