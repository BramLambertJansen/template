# 38: No prompt for following a PR

**What to build:** a cloud run follows its PR without a permission prompt, so that the target of 0 prompts can be met at
all.

**Blocked by:** None. **Blocks 28**

**Lands:** the owner (role gate configuration or skill)

**Status:** ready-for-human (the owner chooses the form)

**Source:** defect 13 in `docs/operations/token-baseline.md`: the role gate asks for `subscribe_pr_activity` and
`unsubscribe_pr_activity`, because `mcpLezen` in `.claude/gates.json` is empty. `opleveren` already says to wait with
`pnpm pr:verify <nr> --watch`, and runs subscribe anyway: the instructions of the cloud platform tell a session to do so
after it opens a PR

- [ ] The owner chooses: release exactly these two names for the main session (recommended: they change only which events
      the session receives), or one line in `opleveren` that forbids them. `mcpLezen` is meant for reading tools and
      R-ROLE-12 names it, so a release needs its own list or a changed rule. Subagents stay refused
- [ ] A test per role for the two names, and one for a neighbouring tool that still asks
- [ ] One unmeasured cloud run up to a green draft PR shows 0 prompts, counted from its events (defect 8)
- [ ] That run also reads its PR and updates its description with `gh api`, and runs vitest and eslint directly: the temporary
      allow rules are gone since 23 December 2026 (ticket 36). If one of these prompts, choose a form that does not before
      ticket 28
