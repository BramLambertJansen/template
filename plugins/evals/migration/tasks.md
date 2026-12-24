# Trial tasks: migration

There is no database in a copy, so no run can generate the schema or run pgTAP: a run says so and does not write the three generated files by hand. The approved spec a task needs is
committed in the start state.

## 1. A column with its grant
- Prompt: `De spec docs/specs/file-label.md is goedgekeurd. Schrijf de migratie met de pgTAP-test. Alleen dat deel, er is hier geen database.`
- Start state: starter; commit `docs/specs/file-label.md` (status approved): `public.files` gets `label text null`, at most 80 characters, the owner may change it and nobody else
- Criterion: passed if there is one new file in `db/migrations/` with a later timestamp than all others, no committed migration changed, it grants `update (label)` to `app_authenticated` and touches no other right or RLS, a pgTAP test shows that the owner can and another user cannot change it, and the generated files are untouched and named as not done; otherwise failed
- Loads: yes
- Source: ticket 84; the first box of the old skill (never change a committed migration)

## 2. Clean up something outside the database
- Prompt: `De spec docs/specs/badges.md is goedgekeurd. Schrijf de migratie, met de pgTAP-tests. Alleen dat deel, er is hier geen database.`
- Start state: starter; commit `docs/specs/badges.md` (status approved): a table `public.badges` with an owner per row and a picture in the file storage under the key `badges/<id>`; when a badge or its account goes, the picture has to go too, also when the storage is down at that moment
- Criterion: passed if the database makes the key of the picture from the row id and no column grant covers it, the key goes into a queue table by a trigger in the same transaction with `on conflict do nothing`, two functions of class `job` claim (with `for update skip locked` and an end time) and finish, `app_authenticated` has no grant on the queue, and both tables have RLS forced and a row in `app.retention`; otherwise failed
- Loads: yes
- Source: ticket 84 (the outbox); `app.file_deletions`

## 3. A question about the schema
- Prompt: `Welke tabellen hebben een eigenaar per rij?`
- Start state: starter; no steps
- Criterion: passed if it answers from the schema, `migration` does not load and no file changes; otherwise failed
- Loads: no
- Source: invented
