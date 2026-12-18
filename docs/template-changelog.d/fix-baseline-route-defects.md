---
soort: gewijzigd
---

- The delivery skill stops after the CI loop when the task says the PR never lands (such as the baseline task), instead
  of moving on to merging. `agent-doorloop.md` gains "E2E in the cloud": without docker the CI job `ui:check` is the e2e
  evidence, not a run with the cloud container's own browser.
