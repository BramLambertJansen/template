---
soort: gewijzigd
---

- While a developer or tester works in the background, the Stop hook of the main session no longer checks their half-written
  code; it checks at the first stop after they are done. Their own SubagentStop, pre-push and CI do not change (spec
  stop-waits-for-builder).
