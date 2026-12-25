---
kind: changed
---

- The pgTAP lists have a kit part and an app part (spec kit-and-app-parts, ticket 51): own functions, security exceptions, insert and delete probes and tables with a period are rows in `db/tests/app/*.psql`, which `functies.sql`, `security.sql`, `schrijfbaarheid.sql` and `purge_expired.sql` read with `\ir`. A row for a kit table or kit function is refused.

### When updating

- Add the five row files `db/tests/app/functions.psql`, `security.psql`, `writability.psql`, `writability-rows.psql` and `purge.psql`, each with only a comment, if the update did not bring them: the kit files stop without them.
- Move your own rows out of `db/tests/functies.sql`, `security.sql`, `schrijfbaarheid.sql` and `purge_expired.sql` to these files, as `insert into app_… values …;` with literal values, and take the kit version of the four files. Every column is filled, except `reden` in `app_catalogus`. A blank reason there no longer counts as a reason.
- The new kit test `test/rails/pgtap-repo.test.ts` runs the form, plan and row-file checks on your `db/tests` in `pnpm test:unit`: start each own `.sql` test there with `begin;`, `set search_path = tap, public;` and `select plan(<n>);` with the right number.
