---
kind: fixed
---

- `pnpm ui:check` starts the Vite dev server with `--no-turbo-fast-api-calls`: in the runner image V8 could abort it
  ("Lazy deopt after a fast API call with return value is unsupported") and every later e2e test then failed. The
  design-system axe test in `e2e/design-system.spec.ts` gets a 90 s timeout instead of 30 s (lesson #1119).
