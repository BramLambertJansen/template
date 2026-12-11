---
kind: changed
---

- The kit scripts from `new-resource.mjs` to the end of `scripts/kit` print their messages in English (phase 6 of the
  English conversion, spec `english-conversion-strings`, part J): `pr:merge`, `pr:resolve`, `pr:verify`, `pr:log`,
  `template:release`, `template:status`, `ratchet`, the toolchain preflight (`✗ toolchain missing`), `new:resource`,
  `nieuwe-app.mjs` and the rest. `template:release` writes the release subheadings `### Added`, `### Changed`,
  `### Fixed`, `### Removed`, `### Documentation` and `### When updating`; fragments keep being read in both languages.
  The files `pnpm new:resource` generates carry English comments; its UI texts in `src/web/copy/ui.ts` stay as they
  are (spec `ui-language`).

### When updating

- A script, alias or note in the app that matches a Dutch message of these kit scripts (for example
  `toolchain ontbreekt`, `Geen merge (ADR 0069)` or `Bij een update naar`) must match the English text now.
