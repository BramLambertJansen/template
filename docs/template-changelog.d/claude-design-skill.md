---
kind: changed
---

- The skill `design` takes the place of the old design skill (spec `docs/template/specs/design-skill.md`): it reads a
  sketch, a design, a house style or a wish back, builds from what the app has and says per part whether it is reused,
  adapted or new. Taking over colours and fonts is its sheet `adopt.md`. The skill `intake` loads it for every new
  screen or part, and the list of the skill `plan` keeps its table of parts.

### When updating

- The skill `adopt-design` is now `design`, with its old text in the sheet `adopt.md`. An addition of your app in `docs/app-skills/adopt-design.md`: move it to `docs/app-skills/design.md` in the PR of the update and remove the old file. The step numbers changed: check each place. Search for `adopt-design` in `CLAUDE.app.md` and your docs, and replace the name.
- When no component fits, an agent now makes one and calls it new in the PR; it no longer stops to ask. You decide by landing, as before. Do you want to be asked first: say so in `CLAUDE.app.md`, "Screens and text", where your app may be stricter.
