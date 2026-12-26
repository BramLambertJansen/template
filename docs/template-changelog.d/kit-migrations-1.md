---
kind: changed
---

- An app made from the starter can take a kit release with a database migration that is older than its own newest one: `check:migrations` lets it through, and asks no reason of it, when the birth card `.kit/owned.json` has it with the same path and value (spec `kit-migrations`, `scripts/kit/check-migrations.mjs`). It counts only together with a green `check:kit`. An own migration must still be the newest, and the message says which of the two it is.
- `check:snapshot` says it when the build in version order fails, and advises a newer timestamp only for a migration of your own that is not on `main` yet. In an app from the starter its messages say that a clash with a migration of the kit waits for the kit.
