---
soort: opgelost
---

- The docs, the comments in `src/` and the templates that an app receives no longer point to files that only the template has, such as the rulebook in a new migration. A
  check on the starter keeps it that way. `pnpm new:resource` now ends with commands an app has: `pnpm typecheck` and
  `pnpm lint` in place of `pnpm gate:fast`.
