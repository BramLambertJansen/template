---
soort: gewijzigd
---

- `env()` checks `BETTER_AUTH_SECRETS`, the variable for rotating `AUTH_SECRET`: the shape in every environment, and in staging and
  production also that the first secret has at least 32 bytes and no demo value. Not set or empty: nothing changes.

### Bij een update

- An app that already uses the variable checks its first secret and its version numbers before it deploys, otherwise the
  API does not start. Do not replace a refused secret or number on sight: that locks people out. The safe corrections are in
  `docs/operations/auth-secret.md`, "The API refuses the value".
