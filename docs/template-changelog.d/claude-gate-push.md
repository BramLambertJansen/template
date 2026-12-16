---
soort: gewijzigd
---

- The pre-push hook runs `pnpm gate:push` instead of the whole `gate:fast`: Prettier, ESLint and Vitest only on what the
  branch changed against its base (`vitest --changed`), the other fast gates as before. A change to configuration, the
  lint rules or the test setup, or a missing base, runs the whole `gate:fast`. CI still runs the whole `gate:fast`, so a
  push takes about a minute instead of seven (`scripts/kit/gate-push.mjs`, R-CI-04).
