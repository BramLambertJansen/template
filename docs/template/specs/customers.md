---
status: approved # proposed | approved | withdrawn — the main session sets the status in the proposal, the owner's merge is the decision (ADR 0046); built follows from the AC coverage (ADR 0104)
namespace: customers
---

# Manage customers

Do not leave out a heading; "n/a — reason" is allowed. Brief: `docs/operations/token-baseline.md` ("The baseline task").
Where the brief is silent, this spec takes the option closest to the `files` resource (spec bestandsopslag) and records
it under Open questions as a decided point.

## Goal

A signed-in user keeps a list of their own customers (name, optional email address, optional note): list, create, edit
and delete, never seeing or changing the customers of someone else.

## Roles and who sees what

- `user` and `admin` both get `customers:read` (list) and `customers:write` (create, edit, delete) in
  `src/shared/permissions.ts`. Core demands MFA for every permission of an admin role, so an admin without MFA gets
  `MFA_REQUIRED` (as for `files:*`).
- Everyone sees and changes only their own rows: the handler filters on `ctx.actor.userId` for the list and RLS limits
  every statement to `owner_id = app.current_user_id()`. A row of someone else is `NOT_FOUND`, never `FORBIDDEN`
  (as files/AC-13). An admin has no extra rights here: no policy or route reads the customers of another account.
- A user without a role (no row in `app.user_roles`) gets `FORBIDDEN`; without a session `UNAUTHENTICATED` (core).

## Data changes (with grants)

One new migration `db/migrations/<timestamp>_customers.sql`, table pattern as `public.files`:

```sql
create table public.customers (
  id uuid not null default gen_random_uuid() primary key,
  owner_id text not null default app.current_user_id() references better_auth."user" (id) on delete cascade,
  name text not null,
  email text,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint customers_name_length check (char_length(name) >= 1 and char_length(name) <= 200),
  constraint customers_name_no_control check (name !~ '[\u0001-\u001f\u007f-\u009f]'),
  constraint customers_email_length check (email is null or (char_length(email) >= 1 and char_length(email) <= 254)),
  constraint customers_note_length check (note is null or (char_length(note) >= 1 and char_length(note) <= 2000))
);
create index customers_owner_created_idx on public.customers (owner_id, created_at desc, id desc);
```

- RLS enabled and forced in the same migration.
- Grants to `app_authenticated`: `select, delete`; `insert (name, email, note)`; `update (name, email, note, updated_at)`.
  Never on `id`, `owner_id` or `created_at`.
- Policies `customers_select_own`, `customers_insert_own`, `customers_update_own` (using and with check),
  `customers_delete_own`, each `owner_id = (select app.current_user_id())`, each with a pgTAP test by name in
  `db/tests/customers.sql`.
- No grant or policy for `app_definer`: nothing purges customers on a schedule.
- Retention catalogue: one row `('public.customers', null, null, 'app', 'with the account (owner_id, on delete cascade)')`
  with the FORCE toggle of R-DB-17 (as the generator template); a row `public.customers` in
  `docs/operations/privacyregister.md` (privacy/AC-2).
- Deleting an account deletes its customers through the foreign key with `on delete cascade`; no eraser
  (`src/api/privacy.ts`: every template table has that cascade).
- The limits 200, 254 and 2000 are `CUSTOMER_LIMITS.maxNameLength`, `MAX_EMAIL_LENGTH` and `CUSTOMER_LIMITS.maxNoteLength`
  in `src/shared/limits.ts`; an integration test keeps the CHECKs equal to them (boundary and boundary + 1).
- `src/api/db/schema.ts` and `db/schema.snapshot.sql` are regenerated (`pnpm db:generate`), never edited.

## Routes and error codes

| Method | Path | Permission | Error codes |
|---|---|---|---|
| GET | `/api/customers` | `customers:read` | `VALIDATION` |
| POST | `/api/customers` | `customers:write` | `VALIDATION` |
| PATCH | `/api/customers/:id` | `customers:write` | `VALIDATION`, `NOT_FOUND` |
| DELETE | `/api/customers/:id` | `customers:write` | `VALIDATION`, `NOT_FOUND` |

Common to every route (core): `UNAUTHENTICATED`, `FORBIDDEN` (no role), `MFA_REQUIRED` (admin without MFA),
`RATE_LIMITED`; rate limit `lezen` for GET, `schrijven` for the rest.

Contract `src/shared/contracts/customers.ts`, every input `.strict()`:

- `customerItem`: `{ id: uuid, name, email: string | null, note: string | null, createdAt: ISO string, updatedAt: ISO string }`.
- Fields (`customerFields`, shared by create and edit): `name` = string, trimmed, 1 to 200 characters, no control
  characters (C0, DEL, C1; same rule as the CHECK); `email` = `null` or a string that is trimmed, then a valid address
  (`z.email()`), then at most `MAX_EMAIL_LENGTH`; `note` = `null` or a string that is trimmed, then 1 to 2000 characters
  (OV-8). All three keys are required in the input
  (`null` clears an optional field); an empty string for `email` or `note` is `VALIDATION`: the form turns an empty
  field into `null`.
- `GET /customers`: `defineListSearch` with sort `newest` only, no filters, `q` searches in `name` (`ilike`, as files);
  `limit` 1 to `CUSTOMER_LIMITS.pageSize` (= `DEFAULT_PAGE_SIZE`); cursor `[sort, createdAt, id]` of the last row;
  output `pageSchema(customerItem)`; order `created_at desc, id desc`.
- `POST /customers`: input the fields; output `customerItem`.
- `PATCH /customers/:id`: input `{ id: uuid }` plus the fields (full replacement of the three fields); sets
  `updated_at = now()`; output `customerItem`.
- `DELETE /customers/:id`: input `{ id: uuid }`; output `null`.

Path parameter `:id`: always `z.uuid()`; another value is `VALIDATION` before the handler touches the database.
Error order per request, as the kit does it (`docs/gouden-pad.md`, "Padparameters en foutvolgorde"): session →
rate limit → `VALIDATION` (contract, also the path parameter) → missing role (`FORBIDDEN`) → permission → MFA
(`MFA_REQUIRED`) → handler (`NOT_FOUND` for no own row). So a user without a role with a non-uuid `:id` gets
`VALIDATION`, as does an admin without MFA with an invalid body (customers/AC-15). A body with an unknown key is
`VALIDATION`. No new error codes.

## Integration

n/a — no external service.

## Copy the shape of

- `src/api/routes/accounts.ts` — `defineRoute`, `tx`, cursor list, `NOT_FOUND` for a row that RLS hides.
- `src/shared/contracts/accounts.ts` — zod contract with `.strict()`, cursor and inclusion in `src/shared/contracts/index.ts`.
- `db/migrations/20261009194039_user_roles.sql` — RLS enabled and forced, grants and policies in the same migration.
- `db/tests/user_roles.sql` — pgTAP per policy by name.
- `test/api/accounts.int.test.ts` — integration with `beginTestDb` and `asUser`, per forbidden role and admin without MFA.
- `src/web/features/accounts/queries.ts` — key factory, mutations that invalidate the list.
- `src/web/features/accounts/accounts-page.tsx` — list page with `AsyncView`, empty state and row actions.
- `src/web/features/accounts/invite-dialog.tsx` — form in a `Dialog` through `<Form>` with server errors.
- `src/web/routes/_app/admin/accounts.tsx` — screen route with `can()` guard and ErrorBoundary; menu item in `src/web/lib/nav.ts`.
- `e2e/accounts.spec.ts` — e2e per AC with axe at 375 and 1280 px.

Closest resource in shape (not in the golden path): `src/api/routes/files.ts`, `src/shared/contracts/files.ts`,
`src/web/features/files/files-page.tsx`, `src/api/privacy.ts` (exporter).

## Reuse and UX

- **Existing components only** (`node scripts/kit/feiten.mjs componenten`): `PageHeader`, `AsyncView`, `DataTable`
  (columns name, email, created on, actions), `EmptyState`, `Dialog` with `Form`, `FormField` (name, email), `Field` with
  `Textarea` for the note (through `useController`, as the file field on `/bestanden`), `FormErrorSummary`, `Button` (`primary` for "Klant toevoegen", `ghost`
  for row actions, `destructive` in the confirmation, `busy` during an action), `ConfirmDialog` for deleting, `Notice`
  (`tone=error`) for an error in the list, toasts through `useToast().success/error`, the next-page button as on
  `/bestanden`. If no existing component fits a need, the developer stops and reports it (R-UI-03); no new component.
- **One dialog for create and edit**: the same form component, empty for create, prefilled for edit. The form schema in
  the feature reuses `customerFields` and maps an empty email or note to `null`.
- **Date** through `format.date`. An empty email shows "—".
- **Screen** `/klanten` (Dutch URL as `/bestanden`, UI language still Dutch: spec ui-language is a proposal), guard
  `can('customers:read')`, ErrorBoundary, menu item "Klanten" in `src/web/lib/nav.ts` for everyone with `customers:read`.
  Create, edit and delete buttons only with `customers:write`.
- **States** on `/klanten`: loading (`AsyncView`), empty (`EmptyState`), error (`Notice`), busy (`busy` on the button
  during save or delete), success (toast), stale (list invalidated after every mutation; editing or deleting a customer
  deleted in the meantime → toast with the text of `NOT_FOUND`, list reloads).
- **All visible text verbatim** (screen texts in `src/web/copy/ui.ts`):

  | Place | Text |
  |---|---|
  | Menu item and page title | "Klanten" |
  | Button on the page | "Klant toevoegen" |
  | Dialog title (create / edit) | "Klant toevoegen" / "Klant bewerken" |
  | Field labels | "Naam" / "E-mailadres (optioneel)" / "Notitie (optioneel)" |
  | Dialog buttons | "Opslaan" / "Annuleren" |
  | Column headers | "Naam" / "E-mailadres" / "Toegevoegd op" / "Acties" |
  | Next page (button / busy) | "Meer laden" / "Meer klanten laden…" |
  | Empty state | "Je hebt nog geen klanten." |
  | Row buttons | "Bewerken" / "Verwijderen" |
  | Confirmation title | "Klant verwijderen?" |
  | Confirmation text | ""{naam}" wordt definitief verwijderd. Dit kan niet ongedaan worden gemaakt." |
  | Confirmation buttons | "Verwijderen" / "Annuleren" |
  | Toasts | "Klant toegevoegd." / "Klant opgeslagen." / "Klant verwijderd." |
  | Name empty | "Vul een naam in." |
  | Name too long | "De naam mag maximaal 200 tekens zijn." |
  | Email invalid | "Vul een geldig e-mailadres in." |
  | Note too long | "De notitie mag maximaal 2000 tekens zijn." |

  Other messages (`NOT_FOUND`, `VALIDATION`, `RATE_LIMITED`) use the existing texts from `src/core/web/copy/errors.ts`.
- **Focus order and keyboard**: page title → "Klant toevoegen" → table (per row "Bewerken", "Verwijderen") → next page.
  The dialog puts focus on the name field and gives it back to the button that opened it; after a delete the focus goes
  to the table or the empty state. Everything works with Tab, Enter and Escape.

## Acceptance criteria

- **customers/AC-1** — Given the permission table, then `customers:read` and `customers:write` are granted to exactly
  `user` and `admin`, and every other role in the registry is refused (a new test file; the existing table test
  `src/shared/permissions.test.ts` checks the whole table, so it gets the two names too, reason R-TEST-02: this spec
  adds them, as spec bestandsopslag did). Test: `src/shared/customers-permissions.test.ts`
- **customers/AC-2** — Given user A with customers and user B, when B lists, then B sees none of A's rows; when B sends
  `PATCH` or `DELETE` for A's id, then `NOT_FOUND` and A's row is unchanged; the same holds for an admin (with MFA)
  against a user's customer. Test: `test/api/customers.int.test.ts`
- **customers/AC-3** — Given a signed-in user, when they create a customer with only a name, then the response is a
  `customerItem` with `email` and `note` `null`, and the row belongs to that user; with a valid email and a note, both are
  stored as sent (trimmed). Test: `test/api/customers.int.test.ts`
- **customers/AC-4** — Given input with an empty or blank name, a name of 201 characters, a control character in the name,
  an invalid email, an empty or blank email or note string, a note of 2001 characters, a missing key or an unknown key,
  then the contract refuses the input (`VALIDATION`); a name of 200 and a note of 2000 characters pass. Test: `src/shared/contracts/customers.test.ts`
- **customers/AC-5** — Given more customers than one page, when the user lists, then the rows come newest first
  (`created_at desc, id desc`), `nextCursor` leads to the next page without gaps or duplicates, the last page has
  `nextCursor: null`, and `q` filters on name. Test: `test/api/customers.int.test.ts`
- **customers/AC-6** — Given an own customer, when the user edits it, then the three fields are replaced (`null` clears
  email and note), `updatedAt` moves forward and `createdAt` stays. Test: `test/api/customers.int.test.ts`
- **customers/AC-7** — Given an own customer, when the user deletes it, then the response is `null` and the row is gone; a
  second delete gives `NOT_FOUND`. Test: `test/api/customers.int.test.ts`
- **customers/AC-8** — Given an `:id` that is not a uuid, when `PATCH` or `DELETE` comes, then `VALIDATION`. Test: `test/api/customers.int.test.ts`
- **customers/AC-9** — Given a user without a role, then every customers route gives `FORBIDDEN`; an admin without MFA
  gets `MFA_REQUIRED`; without a session `UNAUTHENTICATED`. Test: `test/api/customers.int.test.ts`
- **customers/AC-10** — Given the table `public.customers`, then RLS is enabled and forced, each of the four policies
  limits to the own rows, `app_authenticated` cannot insert or update `id`, `owner_id` or `created_at`, and the CHECKs
  refuse a name of 0 or 201 characters, a control character, an email of 255 characters and a note of 2001 characters.
  Test: `db/tests/customers.sql`
- **customers/AC-11** — Given an account with customers, when an admin deletes the account through `DELETE /api/accounts/:id`,
  then its customers are gone and the customers of other accounts remain. Test: `test/api/customers.int.test.ts`
- **customers/AC-12** — Given a user with customers, when they call `GET /api/me/export`, then the exporter `customers`
  holds exactly their own customers (name, email, note, createdAt, updatedAt), oldest first, and none of another user.
  Test: `test/api/customers.int.test.ts`
- **customers/AC-13** — Given the screen `/klanten`, then a user sees the list with the texts of this spec, can add a
  customer through the dialog, edit it, and delete it only after confirming; an empty list shows the empty state; axe
  finds no violations at 375 and 1280 px. Test: `e2e/customers.spec.ts`
- **customers/AC-14** — Given the form, when the name is empty or too long, the email invalid or the note too long, then
  the field shows the text of this spec and no request goes out; an empty email or note is sent as `null`.
  Test: `src/web/features/customers/customers-page.test.tsx`
- **customers/AC-15** — Combined errors follow the kit order: a user without a role with a non-uuid `:id` gets
  `VALIDATION`; an admin without MFA with an invalid body gets `VALIDATION`; a user without a role with valid input gets
  `FORBIDDEN`; user B with a valid uuid of A's row gets `NOT_FOUND`; an invalid body (`VALIDATION`) on `POST` writes no
  row. Test: `test/api/customers.int.test.ts`
- **customers/AC-16** — Given `CUSTOMER_LIMITS` and `MAX_EMAIL_LENGTH`, then the CHECKs on `public.customers` accept exactly
  the limit and refuse limit + 1 for name, email and note. Test: `test/datapad/customers-limits.int.test.ts`
- **customers/AC-17** — Given an actor with `customers:read` but without `customers:write`, when they open `/klanten`, then
  the list shows, without the add, edit and delete buttons and without the actions column.
  Test: `src/web/features/customers/customers-read-only.test.tsx`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Edit or delete of a customer deleted in another tab | toast with the `NOT_FOUND` text, list reloads | `NOT_FOUND` |
| Two concurrent edits of the same customer | last write wins (no version column, as files) | — |
| Name with only spaces | trimmed to empty | `VALIDATION` |
| Same name twice | allowed, no uniqueness | — |
| Email with upper case | stored as sent (no normalisation; it is contact data, not a login) | — |
| Cursor of another sort or forged | as files (`decodeListCursor`) | `VALIDATION` |
| Admin without MFA | refused before the handler | `MFA_REQUIRED` |

## Also affects

- Security suite: a new resource in `test/security/resources.ts` (route classification and samples) and the lines of
  `PERMISSIE_ORACLE` in `test/security/fixtures.ts`, by the tester.
- Privacy: exporter `customers` in `src/api/privacy.ts` (R-PRIV-04); row in `docs/operations/privacyregister.md` and in
  `app.retention`.
- Frozen template oracle in the existing test `test/security/actorsoorten.test.ts` (`BEVROREN_BRON.oracle` and
  `USER_MAG`): it must stay equal to the live permission source, so it gets `customers:read` and `customers:write`.
  Reason for changing an existing test (R-TEST-02): the spec adds permissions to the source that test freezes; the
  files spec did the same.
- Branded ID `CustomerId` in `src/shared/ids.ts` and `"public.customers.id": "CustomerId"` in `db/ids.json` (as `FileId`).
- Navigation (`src/web/lib/nav.ts`) and its test.
- Docs (R-WORK-15): `docs/gouden-pad.md` or the user docs where the files screen is described get the customers screen.

## Out of scope

- A maximum number of customers per user (files has `maxPerUser` because of storage cost; the rate limit bounds this table).
- Sorting other than newest, filters, bulk actions, CSV export, import.
- Audit rows (files writes none either).
- Sharing customers between accounts or an admin view of them.

## Test plan

- Tester first (risk work): the tests of AC-1 to AC-14 and the security-suite entry, failing on assertions.
- Developer: migration (skill `migratie`), contract, route (skill `nieuw-route`), screen (skill `nieuw-scherm`), exporter.
- Local: `pnpm gate:fast`; `pnpm test:db`, `pnpm check:snapshot` and `pnpm ui:check` in the runner or as CI evidence
  through `pnpm pr:verify <nr>`.

## Open questions

- **OV-1 ✅ decided** — Maximum per user: none (out of scope); files caps for storage cost, customers have none.
- **OV-2 ✅ decided** — List search: `defineListSearch` with sort `newest` and `q` on name, as files.
- **OV-3 ✅ decided** — Edit is `PATCH` with all three fields (full replacement), as the simplest form; `null` clears.
- **OV-4 ✅ decided** — Export: an exporter `customers` as files has `bestanden` (R-PRIV-04); no eraser (cascade).
- **OV-5 ✅ decided** — Name forbids control characters (as the file name); the note allows them (multi-line text).
- **OV-7 ✅ decided** — Sort key `newest`, not `nieuwste` as files: a new identifier is English (R-CODE-10).
- **OV-8 ✅ decided** — Email and note are trimmed before the checks (email: trim, then format, then length; note: trim,
  then 1 to 2000), so blank is `VALIDATION`; the form maps an empty or blank field to `null`.
- **OV-6 ✅ decided** — UI texts Dutch and URL `/klanten`, as `/bestanden`, until spec ui-language is built.
