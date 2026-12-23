# 38: No prompt for following a PR

**What to build:** a cloud run follows its PR without a permission prompt, so that the target of 0 prompts can be met at
all.

**Blocked by:** None. **Blocks 28**

**Lands:** the owner (role gate configuration or skill)

**Status:** open: this release, then the second run

**Source:** defect 13 in `docs/operations/token-baseline.md`: the role gate asks for `subscribe_pr_activity` and
`unsubscribe_pr_activity`, because `mcpLezen` in `.claude/gates.json` is empty. `opleveren` already says to wait with
`pnpm pr:verify <nr> --watch`, and runs subscribe anyway: the instructions of the cloud platform tell a session to do so
after it opens a PR

- [x] The owner chose on 23 December 2026: release exactly these two names for the main session, in their own list next to
      `mcpLezen` (ADR 0125). They change only which events the session receives. Subagents stay refused
- [x] A test per role for the two names, and one for a neighbouring tool that still asks
      (`test/hooks/rolhek-follow-pr.test.ts`)
- [ ] One unmeasured cloud run up to a green draft PR shows 0 prompts, counted from its events (defect 8)
- [x] That run also reads its PR and updates its description with `gh api`, and runs vitest and eslint directly: the temporary
      allow rules are gone since 23 December 2026 (ticket 36). If one of these prompts, choose a form that does not before
      ticket 28

**Run of 23 December 2026** (draft PR #1651, closed): 2 prompts, `send_later` and `delete_trigger` of its own check-in.
Subscribe, unsubscribe, `gh api` GET and PATCH, vitest and eslint gave none. Both prompts are released by ADR 0125
decisions 5 and 6; a second run after this release must show 0.
