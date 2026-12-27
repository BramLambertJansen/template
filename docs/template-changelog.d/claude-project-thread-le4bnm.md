---
kind: changed
---

- The guard of an app reads a bracket expression (`[abc]`, `[!x]`, `[[:alpha:]]`) at least as broadly as the shell, in commands, git pathspecs, Grep, Glob and MCP input, and refuses a quoted or escaped `]`, `-` or `:` inside an unquoted bracket. In a word with a variable it refuses any quoted text behind a bracket, except behind a plain one such as `[id]`. Write a range such as `[0-9]` or the literal name (spec `starter-guard-brackets`, `starter/hooks/guard.mjs`).
