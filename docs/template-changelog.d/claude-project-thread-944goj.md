---
soort: gewijzigd
---

- CI: a PR that changes only Markdown under `docs/` (outside `docs/operations/`, with or without `.kit/budget.json`) no longer
  runs the parts of `gate:slow`, the image build and the test halves of `check:new-resource`. The job `docs-lane` decides that
  and fails closed; the required check names do not change and `main` still runs everything (spec `docs-lane`, ADR 0122).
