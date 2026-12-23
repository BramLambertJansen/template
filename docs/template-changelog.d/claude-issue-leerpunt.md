---
soort: gewijzigd
---

- A lesson is created, commented, updated and closed with `pnpm issue:leerpunt`, the same locally and in the cloud
  (spec `issue-leerpunt`, ADR 0120). Before every write it checks that the number is an open lesson, before a closing also
  the account. The reviewer reads lessons on `template.repository`.
- The role gate refuses, for every role, the `gh issue` reads and lesson actions and the GitHub MCP issue tools, and names
  the form that replaces them.

### Bij een update

- Remove your own `gh issue` rules from `permissions.allow` in `.claude/settings.json`; they no longer release anything.
