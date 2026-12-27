---
soort: gewijzigd
---

- In `.github/workflows/ci.yml` the four shared blocks (toolchain, cage script, pnpm store path and cache) stand once, with YAML anchors; jobs, check names and what runs
  are unchanged (spec `workflow-shared-steps`). Tests that read `ci.yml` write the aliases out with `test/rails/workflow-text.ts`.

### Bij een update

- If the app changed one of these shared steps in `.github/workflows/ci.yml`: put the change at the anchor (`&name`) when every job may get it, or write the step out in the one job that differs. Tests that read `ci.yml` know only the four forms used there (`- &name`, `- *name`, `run: &name |`, `run: *name`).
