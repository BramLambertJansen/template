---
soort: gewijzigd
---

- The pre-push hook also runs the by-path tests that most often turned CI red: a new file without a class in
  `.kit/starter.json`, a text that an English-conversion fixture keeps, and a kit component without an example. The local
  component list no longer comes from a stale Vitest cache (`scripts/kit/push-by-path.mjs`, spec `push-gate-by-path`, ADR 0118).
