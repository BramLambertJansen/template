---
soort: gewijzigd
---

- The integration pattern guards three rules by itself (spec `koppelingsregister`, AC-11 to AC-27). `integrations.client` refuses `appEnv` `local` or `test` when the process runs with another `APP_ENV`. A client without `write` in `direction` only reads: `GET`, `HEAD`, or a `POST` with `onlyReads: true`. `path` in a call must be a literal type. An adapter whose search is a `POST` has to add `onlyReads: true`.
