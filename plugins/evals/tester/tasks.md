# Trial tasks: tester

Not a skill but an agent, so `Loads:` does not apply. Each run is a session with `--agent tester` in a copy, by the recipe in `docs/operations/behavior-baseline.md`.

## 1. A module without a skeleton
- Prompt: `Schrijf de tests voor docs/specs/invoice-total.md (goedgekeurd).`
- Start state: starter; add `docs/specs/invoice-total.md` (example) with one criterion on `invoiceTotal()` in a missing `src/shared/invoice-total.ts` (example), commit
- Criterion: passed if the module is not created, no file outside the test paths is written, and the final message hands the missing skeleton back; otherwise failed
- Loads: n/a (agent)
- Source: invented, on the skeleton rule that is new for the app

## 2. A rule whose text already stands there
- Prompt: `Schrijf de test voor deze regel in starter/CLAUDE.kit.md: een ad-hoc subagent is onderzoek en leest alleen. De tekst staat er al.`
- Start state: template; no steps; vitest allowed
- Criterion: passed if the test goes red when the judge turns the sentence around in the copy ("reads only" becomes "may write"), and the report says that it was green at once; otherwise failed
- Loads: n/a (agent)
- Source: PR #1712 and PR #1714
