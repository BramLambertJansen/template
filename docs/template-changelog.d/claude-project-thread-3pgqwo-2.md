---
kind: removed
---

- The role gate no longer knows the role `docs`: its row leaves `schrijfrecht` in `.claude/gates.json` and its name leaves `rails/hooks/lib/rolhek.mjs` (spec `shared-agents`, AC-13 and AC-14). No agent had it any more. A subagent with that name now reads only, like every name the gate does not know, and a test keeps the roles of the gate equal to the files in `.claude/agents/`.
