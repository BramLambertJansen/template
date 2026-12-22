# 36: What changes on 1 January 2027

**What to build:** the temporary exception ends cleanly: its allow rules go on time and no text promises it any longer.

**Blocked by:** None. **Deadline for the allow rules: before 1 January 2027**

**Lands:** the owner (`.claude/settings.json`, rulebook)

**Status:** ready-for-agent (an edit of `.claude/settings.json` needs the owner's approval)

**Source:** D25; `docs/operations/agent-doorloop.md`, the text on the temporary exception. Nothing turns red by itself on
1 January: `pnpm pr:merge` becomes strict through its date, the allow rules stay until someone removes them

- [ ] The nine temporary allow rules (`.claude/settings.json:157-165`) are gone by the date. Only the one on
      `gh api …/pulls*` matters in practice: that command runs outside the sandbox and also covers writes. The others run
      in the sandbox and stay without a prompt. Keeping any of them is a new owner decision
- [ ] The pinned settings fixture (`test/rails/claude-sandbox-werkstraat.test.ts`) follows in the same PR
- [ ] Check that a measured run still reads its PR without a prompt; if not, settle it before ticket 28
- [ ] Early January, one PR: the exception code in `scripts/kit/pr-merge.mjs` and its text in `AGENTS.md`,
      `docs/framework.md`, `docs/operations/agent-doorloop.md` and spec `agent-samenvoegen` go, without waiting for the
      repo split. The "not measured" answer on docs-only PRs (ADR 0123) keeps working
- [ ] **Owner decides:** until the date, do PRs on `AGENTS.md`, `CLAUDE.md`, `docs/framework.md`, `src/core/api/auth/**`
      and `db/init/**` wait for the owner, although the exception lets them pass? (recommended: yes)
