---
soort: gewijzigd
---

- In the runner, each `ui:check` part ends its CI log with the duration of every e2e file (`playwright.config.ts`,
  `reportSlowTests`). `e2e/app-thema.spec.ts` and `e2e/design-system-coverage.spec.ts` run in Playwright's parallel
  mode, so their independent tests spread over the parts instead of landing as one block in `ui:check 1/3`
  (`docs/operations/testuitvoering.md`).
