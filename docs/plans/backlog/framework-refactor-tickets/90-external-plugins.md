# 90: External plugins: what stays, what goes off

**What to build:** one list of plugins from others that we use, with a setup command, and everything our own skills replace is off.

**Blocked by:** 77 to 83 for switching off, 87 for `skill-creator`; the list can start at once

**Lands:** the owner (settings, and clicks on claude.ai)

**Status:** built, the owner lands it (spec `external-plugins`)

**Source:** D40; `../skills-plugin.md` §4; `../claude-code-plugins-sweep.md`; plan §10; ticket 11

- [x] Stays: `claude-security` and `context7` (own computer only). `skill-creator` is off: ticket 87 does not use it (D53)
- [x] `typescript-lsp` needs a binary that is not installed. The advice of the skill `dependency-vetting`: `typescript-language-server` 6.1.0 is the real one, but do not add it, because its makers
      expect TypeScript 7 to take its place. The owner agreed; the plugin is off. Look again at the move to TypeScript 7
- [x] `claude-security` went through the admission check, and a trial scan found the planted fault. It scans ultra work on login, permissions, data isolation, money or an integration, next to `security-review`
- [x] Not taken, each with its reason in the list: `hookify`, `security-guidance`, Trail of Bits, the Supabase RLS skill, `claude-md-management`, `plugin-dev`
- [x] `agentic-council` and `superpowers` are off. A session after that built a small fix the normal way (in the PR)
- [x] No `scripts/kit/plugins-setup.mjs` (owner): the official marketplace refuses a pin to a commit, and local sessions load the plugins of claude.ai too. The list is in `docs/ENVIRONMENT.md`
- [x] Fixed load before and after in the PR and in `docs/operations/token-baseline.md`

Left: the report of `claude-security` says `unverified` until the role gate lets three reading options of `git diff` through (`--no-ext-diff`, `-M`, `--relative`). That is a guard change, so a PR of its own.
