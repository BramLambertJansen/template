---
soort: gewijzigd
---

- Three work routes for app and factory work replace light, full, risk work and critical work: **lite** (a limited fix, the main session
  builds, a fresh reviewer reviews), **full** (the `developer` builds) and **ultra** (the whole risk list of R-WORK-04, floor files and what guards the
  work: tester first, skill `security-review`, the owner always merges). In doubt the higher route; the path still sets who merges
  (ADR 0126, R-WORK-02 to R-WORK-05). In an app: mark a spec `full` or `ultra`, and name every changed existing test or spec with its reason in the PR
  (`docs/framework.md`, `AGENTS.md`, `.claude/agents/`, `.claude/skills/`, `starter/`).
