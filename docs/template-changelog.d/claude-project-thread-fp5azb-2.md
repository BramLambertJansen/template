---
kind: added
---

- An agent finds the component that already does what it needs: `node scripts/kit/code-map.mjs --components <words>`
  searches the app's own components, those of the framework and, by name, those that still live in one screen (spec
  `docs/template/specs/component-search.md`, `scripts/kit/component-search.mjs`). Every component of the kit has a
  `@purpose` line, and `pnpm check:catalog` asks for one. An app gets the rules for screens in `.claude/rules/web.md`.

### When updating

- Give each own component in `src/web/ui` its line, directly above its declaration:
  `/** @purpose <what it is for>. Also: <other words>. */`. Until then `pnpm check:catalog` stays green and names it.
- An app that already has its own `.claude/rules/web.md` moves that text to `CLAUDE.app.md`, "Screens and text", first.
