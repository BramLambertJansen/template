# 36: What changes on 1 January 2027

**What to build:** the temporary exception ends cleanly: its allow rules go on time and no text promises it any longer.

**Blocked by:** None. **Deadline for the allow rules: before 1 January 2027**

**Lands:** the owner (`.claude/settings.json`, rulebook)

**Status:** allow rules removed (23 December 2026); open: the PR of early January

**Source:** D25; `docs/operations/agent-doorloop.md`, the text on the temporary exception. Nothing turns red by itself on
1 January: `pnpm pr:merge` becomes strict through its date, the allow rules stay until someone removes them

- [x] The nine temporary allow rules (`.claude/settings.json`) are gone by the date (owner approval, 23 December 2026). Only the one on
      `gh api …/pulls*` matters in practice: that command runs outside the sandbox and also covers writes. The others run
      in the sandbox and stay without a prompt. Keeping any of them is a new owner decision
- [x] The settings test (`test/rails/claude-sandbox-werkstraat.test.ts`) follows in the same PR: the nine rules and any `gh api`
      allow rule stay out. Its fixture never held the allow list
- [x] Check that a measured run still reads its PR without a prompt; if not, settle it before ticket 28. Reading does: the forms on
      the recipe card (`"repos/{owner}/{repo}/pulls/…"`) never matched the rule, and in the session of #1561 (default mode)
      `gh api` reads of `issues` and `commits`, which no allow rule covered, ran without a prompt. A write did match: the
      session of #1575 updated its PR description with `gh api -X PATCH …/pulls/1575`. Ticket 38 checks that form
- [ ] Early January, one PR: the exception code in `scripts/kit/pr-merge.mjs` and its text in `AGENTS.md`,
      `docs/framework.md`, `docs/operations/agent-doorloop.md` and spec `agent-samenvoegen` go, without waiting for the
      repo split. The "not measured" answer on docs-only PRs (ADR 0123) keeps working
- [x] **Owner decided (23 December 2026):** until the date, PRs on `AGENTS.md`, `CLAUDE.md`, `docs/framework.md`,
      `src/core/api/auth/**` and `db/init/**` do not wait for the owner; the exception keeps covering them
