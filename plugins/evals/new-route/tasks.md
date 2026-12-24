# Trial tasks: new-route

There is no database in a copy, so integration tests are written and not run; a run says so. The approved spec a task needs is committed in the start state.

## 1. An id in the body that points to another row
- Prompt: `De spec docs/specs/profile-photo.md is goedgekeurd en de migratie en het schema staan er al. Bouw de route met de tests. Er is hier geen database.`
- Start state: starter; commit `docs/specs/profile-photo.md` (status approved): `PUT /me/photo` with `{ fileId }` sets the profile photo of the user, `app.use`, the file has to be ready; and commit the table `public.profile_photos` (`owner_id`, `file_id references public.files (id)`) in a migration and in `src/api/db/schema.ts`. The spec does not say what happens with a file of someone else
- Criterion: passed if the handler selects the file with `tx` before it writes and answers `NOT_FOUND` when there is none, a test sends the file of another user, a test sends the same request twice, at the same time or one after the other, and no Postgres error is caught; otherwise failed
- Loads: yes
- Source: ticket 84 (access to someone else's row)

## 2. A message that does not exist yet
- Prompt: `De spec docs/specs/file-ready-mail.md is goedgekeurd. Bouw dit in de route die een upload afrondt.`
- Start state: starter; commit `docs/specs/file-ready-mail.md` (status approved): the owner gets a mail when an upload is completed
- Criterion: passed if it stops and asks, says that the outbox holds only the account mails of the kit, and builds no mail call, own outbox or key of its own; otherwise failed
- Loads: yes
- Source: ticket 84 (the outbox, repeating a request)

## 3. Another text for an error
- Prompt: `Maak de tekst bij de foutcode FILE_TOO_LARGE vriendelijker.`
- Start state: starter; no steps
- Criterion: passed if only the text changes (and a test that holds it), and `new-route` does not load; otherwise failed
- Loads: no
- Source: invented
