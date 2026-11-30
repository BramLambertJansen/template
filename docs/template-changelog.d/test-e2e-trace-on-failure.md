---
soort: gewijzigd
---

- `pnpm ui:check` bewaart bij een rode e2e-test een Playwright-trace en een screenshot in `.runner-output/test-results/`
  (`playwright.config.ts`, alleen in de runner); CI uploadt ze met het bestaande artefact `runner-output-<n>`. Een instabiele
  test is daarmee na één rode run te verklaren (uitleg in `docs/operations/recepten.md`, "Waarom deze vormen").
