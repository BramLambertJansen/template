# 57: App rules and skill extensions

**What to build:** an app adds its own rules and sharpens a kit skill without editing a kit file.

**Blocked by:** 40, 49; both done

**Lands:** the owner (`starter/**`)

**Status:** built, the owner lands it (spec `app-extensions`)

**Source:** D26, D35; `../app-updates.md` §7

- [x] `CLAUDE.md` imports `AGENTS.md`, `CLAUDE.kit.md`, `CLAUDE.app.md` and `docs/app.md`; the last two are seed files with an outline
- [x] Every kit skill and agent reads `docs/app-skills/<name>.md` when it exists: it may add or narrow, on a floor step only add, never lift a rule. For a shared skill the line stands once, in `starter/.claude/repo.md` (spec shared-skills). The assembly fails
      when the line is missing
- [x] The release carries the list of adopted extensions, which only grows (§13)
- [x] The form of an extension is the one of `../skills-plugin.md` §2, so F3 can compose it without a rewrite
- [x] The fixed load of an app does not grow beyond the lines of these files; measured before and after
