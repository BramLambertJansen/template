---
kind: changed
---

- The floor list names more security outcomes of the product and a keep list of boundary tests, and a test requires a full
  commit SHA for every external action (spec `floor-list` AC-5 to AC-8; `.kit/floor.json`, `test/rails/action-pins.test.ts`).
- `pnpm pr:merge` leaves a change to the landing script, the attack corpora or `test/security/resources.ts` to the owner
  (spec `agent-samenvoegen` AC-14; `scripts/kit/pr-merge.mjs`).

### Bij een update

- Every new route or resource changes `test/security/resources.ts`, so the owner lands that PR.
- An own action in a workflow needs a full commit SHA instead of a tag.
