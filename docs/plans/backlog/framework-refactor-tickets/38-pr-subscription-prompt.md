# 38: No prompt for following a PR

**What to build:** a cloud run follows its PR without a permission prompt, so that the target of 0 prompts can be met at
all.

**Blocked by:** None

**Lands:** the owner (role gate configuration or skill)

**Status:** built (#1647, #1655, #1663); the small lite run had 0 prompts but set no check-in, so the first ordinary cloud session that sets and removes one is the final proof (box 3)

**Source:** defect 13 in `docs/operations/token-baseline.md`: the role gate asks for `subscribe_pr_activity` and
`unsubscribe_pr_activity`, because `mcpLezen` in `.claude/gates.json` is empty. `opleveren` already says to wait with
`pnpm pr:verify <nr> --watch`, and runs subscribe anyway: the instructions of the cloud platform tell a session to do so
after it opens a PR

- [x] The owner chose on 23 December 2026: release exactly these two names for the main session, in their own list next to
      `mcpLezen` (ADR 0125). They change only which events the session receives. Subagents stay refused
- [x] A test per role for the two names, and one for a neighbouring tool that still asks
      (`test/hooks/rolhek-follow-pr.test.ts`)
- [ ] A cloud run up to a green draft PR shows 0 prompts, counted from its events (defect 8). The small lite run
      of ticket 28 (23 December 2026, #1668) had 0 prompts but set no check-in of its own, so the first ordinary cloud run up to a green draft PR that sets
      and removes one, with the project hooks on, counts for this (D52: there is no measurement round any more); no run started by hand for it, because the cause and the fix were reproduced locally
- [x] That run also reads its PR and updates its description with `gh api`, and runs vitest and eslint directly: the temporary
      allow rules are gone since 23 December 2026 (ticket 36). If one of these prompts, choose a form that does not before
      ticket 28

**Run of 23 December 2026** (draft PR #1651, closed): 2 prompts, `send_later` and `delete_trigger` of its own check-in.
Subscribe, unsubscribe, `gh api` GET and PATCH, vitest and eslint gave none. Both prompts are released by ADR 0125
decisions 5 and 6.

**Second run, same day** (draft PR #1660, closed): `send_later` gave no prompt; `delete_trigger` gave 2, because the session sent
`own_check_in` as the string `"true"`. Cause and fix: spec `cloud-netwerkvorm` F19 and F20, point 10.
