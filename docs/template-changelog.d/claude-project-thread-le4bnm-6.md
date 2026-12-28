---
kind: changed
---

- The Bash sandbox refuses to read `.env` and `.env.<x>` in the folder where the session starts and in every folder below it, not only in that folder itself. `.env.example` stays readable there (spec `docs/template/specs/claude-sandbox-werkstraat.md`, AC-15 and AC-16; `.claude/settings.json`).

### When updating

- Start a new session after the update: a session reads its settings at the start.
- A tracked `.env.<x>` in a subfolder, other than `.env.example`, is hidden in the sandbox, so git shows it as changed there. Give such a file another name.
