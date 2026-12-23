---
soort: gewijzigd
---

- Full work starts from a **brief** of at most 20 lines in the PR instead of a spec; only ultra keeps a full spec, written by the `architect`. The brief names
  every done criterion with its test, the tests that will change, the layer rules and the living specs it touches, and the `reviewer` reads it before
  the build. Too big for a brief means splitting the work or writing a spec. The owner merges full work that adds or changes behavior (ADR 0128,
  R-WORK-04, R-WORK-07, R-WORK-18). In an app: existing specs stay living; the form is in the skill `spec` (`starter/`, `.claude/skills/spec/SKILL.md`).
