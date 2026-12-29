---
soort: gewijzigd
---

- The sort of `GET /api/files` is `newest`, and a list from `pnpm new:resource` sorts on `newest` and `oldest` with the
  item field `createdAt` (`src/shared/contracts/files.ts`, `scripts/kit/templates/`). The old names are refused, without
  an alias. What a user reads on the screen does not change.

### Bij een update

- An existing app keeps its own `src/shared/contracts/files.ts` and its generated lists, so nothing changes by itself.
  To take the new names, change the contract and all its callers together, or change nothing.
- After such a change is deployed, a list that was open during the deploy needs a reload before its next page.
