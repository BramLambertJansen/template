---
soort: gewijzigd
---

- The names and example texts of the tests in `src/` and `e2e/` are in English, and so are the messages of thrown errors
  such as `Permission 'x' already exists in core` (`src/core/shared/can.ts`, `src/core/shared/errors.ts`,
  `src/core/web/lib/format.ts`). What a user sees does not change.

### Bij een update

- An own test that finds a case of `shellContractCases` (`src/core/web/ui/testing.tsx`) by its Dutch name must use the
  English one.
- An own test that looks for the old Dutch message of such an error (`bestaat al in core`, `geen geldige ISO-tijd`) must
  look for the English one.
