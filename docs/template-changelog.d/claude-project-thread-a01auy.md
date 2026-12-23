---
kind: changed
---

- The role gate lets the main session follow its PR without a question: exactly `subscribe_pr_activity` and
  `unsubscribe_pr_activity` of the cloud server `claude-code-remote` (ADR 0125, spec `cloud-netwerkvorm` point 9). A subagent is
  still refused and every other MCP tool still asks.
