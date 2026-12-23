# 90: External plugins: what stays, what goes off

**What to build:** one list of plugins from others that we use, with a setup command, and everything our own skills replace is off.

**Blocked by:** 77 to 83 for switching off, 87 for `skill-creator`; the list can start at once

**Lands:** the owner (settings, and clicks on claude.ai)

**Status:** waits

**Source:** D40; `../skills-plugin.md` §4; `../claude-code-plugins-sweep.md`; plan §10; ticket 11

- [ ] Stays per D40: `typescript-lsp`, `context7` (local only), `claude-security`. `skill-creator` was the engine of the eval harness: with D53 it only stays when ticket 87 uses it
- [ ] `typescript-lsp` needs a binary that is not installed: a new dependency, put to the owner with the result of ticket 83
- [ ] `claude-security` goes through the admission check because of its always-on hooks. Then it is decided when it runs on ultra, next to `security-review`
- [ ] Still undecided since 16 December, each with a yes or no and a reason: `hookify`, `security-guidance`, Trail of Bits (its licence carries over to derived skills), the Supabase RLS skill,
      `claude-md-management`, `plugin-dev`
- [ ] `agentic-council` and `superpowers` go off when their replacements are on `main`. A session after that still builds a small fix the normal way
- [ ] `scripts/kit/plugins-setup.mjs` installs the pinned list locally and prints what the owner switches on at claude.ai
- [ ] Fixed load before and after in the PR, as a number and not as a target
