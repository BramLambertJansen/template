---
soort: toegevoegd
---

- CI: the job `early-tests` runs the new and changed unit, integration and pgTAP tests of a PR on their own and sets
  failures that only wait for the implementation (501) apart from real ones. Not a required check; the gates are
  unchanged (spec `early-tests`, `docs/operations/testuitvoering.md`).
