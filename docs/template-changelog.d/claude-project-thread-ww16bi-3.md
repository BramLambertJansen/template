---
kind: added
---

- `pnpm check:budget` shows how many words a skill and all descriptions together gained, and asks for a `Factory-growth:` line (spec skill-size-credit).
- A skill that builds on someone else's work names its source: `## Sources`, `plugins/sources.json` and `plugins/THIRD-PARTY-NOTICES.md`; the notices ship with the starter.
- The starter skill `new-integration` no longer has `disable-model-invocation`: the agents that must use it could not load it.
