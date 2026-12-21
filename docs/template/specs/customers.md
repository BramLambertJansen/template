---
status: approved # proposed | approved | withdrawn — the main session sets the status in the proposal, the owner's merge is the decision (ADR 0046); built follows from the AC coverage (ADR 0104)
namespace: customers
---

# Manage customers

Do not leave out a heading; "n/a — reason" is allowed. If an answer is missing, the agent asks for it.

Risk work (a new permission, data isolation; R-WORK-04): full route with a separate tester and reviewer. For this run the main
session writes the spec (no architect, no ADR, per the task brief). Where the brief is silent, the choice closest to the existing
`files` resource (spec `files`) is made and recorded under "Open questions" as decided.

The resource takes the route set of `pnpm new:resource` (list, create, `PATCH`, `DELETE`; no single-row `GET`) and the `:id`
shape, but the output shapes and the single sort of `files` (create and update return the customer, not `{ id }` or `null`; only
`nieuwste`, no `oudste`). Built by hand: the generator reads only `docs/specs/<name>.md` (app specs), and a template spec lives in
`docs/template/specs/` (OV-1).

## Goal

A signed-in user keeps a list of their own customers (name, email address, note): list, create, edit and delete after confirmation.

## Roles and who sees what

| Role | Own customers | Customers of someone else | Note |
|---|---|---|---|
| anonymous | nothing (`UNAUTHENTICATED`) | nothing | |
| without a role | nothing (`FORBIDDEN`) | nothing | |
| `user` | list, create, edit, delete (`customers:read`, `customers:write`) | nothing: `NOT_FOUND`, never `FORBIDDEN` (no existence oracle) | |
| `admin` | as `user`, with MFA (every admin permission demands MFA, ADR 0040 point 11) | nothing: no extra rights here | without MFA: `MFA_REQUIRED` |
| `app_definer`, `app_jobs` | no privilege on `public.customers` | | |

## Data changes (with grants)

One new migration `db/migrations/<timestamp>_customers.sql`, table pattern of `db/migrations/20261127120000_files.sql`:

- **`public.customers`**:
  - `id uuid not null default gen_random_uuid() primary key` (brand `CustomerId` in `db/ids.json`);
  - `owner_id text not null default app.current_user_id() references better_auth."user" (id) on delete cascade`;
  - `name text not null`, CHECK `char_length(btrim(name)) >= 1 and char_length(name) <= 200` (= `CUSTOMER_LIMITS.nameMax`);
  - `email text` (nullable), CHECK `email is null or (char_length(email) <= 254 and position('@' in email) > 1)` (254 =
    `MAX_EMAIL_LENGTH`; the full format check is the contract's `z.email()`, the CHECK is the last line of defence);
  - `note text` (nullable), CHECK `note is null or (char_length(note) >= 1 and char_length(note) <= 2000)` (= `CUSTOMER_LIMITS.noteMax`);
  - `created_at timestamptz not null default now()`;
  - index on `(owner_id, created_at desc, id desc)` (owner and cursor).
- RLS enabled and forced. Policies `to app_authenticated`, all with `owner_id = (select app.current_user_id())`:
  `customers_select_own`, `customers_insert_own` (with check), `customers_update_own` (using and with check), `customers_delete_own`.
- Grants to `app_authenticated`: `select, delete` on the table; `insert (name, email, note)`; `update (name, email, note)`. Never on
  `id`, `owner_id`, `created_at`; never TRUNCATE, REFERENCES, TRIGGER; nothing for PUBLIC.
- Retention catalogue (R-DB-17): one row `('public.customers', null, null, 'app', 'as long as the account exists; the cascade on
  better_auth."user" deletes the rows')` in the R-DB-17 form (`no force`, insert, `force`). The exact column list follows the existing
  rows of `app.retention` (see the files migration).
- No new function, no trigger, no security definer.
- `pnpm db:generate` regenerates `db/schema.snapshot.sql` and `src/api/db/schema.ts`.

## Routes and error codes

All routes through `defineRoute`, input `.strict()`, contract in `src/shared/contracts/customers.ts`, handler in
`src/api/routes/customers.ts`, both in the lists (`src/shared/contracts/index.ts`, `src/api/app.ts`). Rate limit by default per
method (GET `lezen`, otherwise `schrijven`).

| Method | Path | Permission | Error codes |
|---|---|---|---|
| GET | `/api/customers` — `{ sort?, q?, cursor?, limit? }` → `{ items: Customer[], nextCursor }` | `customers:read` | `VALIDATION`, `RATE_LIMITED` |
| POST | `/api/customers` — `{ name, email, note }` → `Customer` | `customers:write` | `VALIDATION`, `RATE_LIMITED` |
| PATCH | `/api/customers/:id` — `{ id, name, email, note }` → `Customer` | `customers:write` | `VALIDATION`, `NOT_FOUND`, `RATE_LIMITED` |
| DELETE | `/api/customers/:id` → `null` | `customers:write` | `VALIDATION`, `NOT_FOUND`, `RATE_LIMITED` |

Plus the fixed codes of every route (`UNAUTHENTICATED`, `FORBIDDEN`, `MFA_REQUIRED`, `CSRF_REJECTED`).

**Contract fields** (limits from `src/shared/limits.ts`, messages Dutch as in `inviteInput`):

- `Customer` = `{ id: uuid, name: string, email: string | null, note: string | null, createdAt: string }` (ISO 8601 with time zone,
  microseconds, the same value as in the cursor).
- `name`: `z.string().trim().min(1, 'Vul een naam in.').max(200, 'Hooguit 200 tekens.')`.
- `email`: `z.email('Vul een geldig e-mailadres in.').max(MAX_EMAIL_LENGTH).nullable()`; required key, `null` = no address.
- `note`: `z.string().trim().min(1).max(2000, 'Hooguit 2000 tekens.').nullable()`; required key, `null` = no note; an empty or
  whitespace-only note is `VALIDATION` in the API (the form sends `null` instead).
- `PATCH` replaces all three fields (no partial update): the edit form always sends the whole customer.
- Path parameter `id`: `z.uuid().pipe(CustomerId)` (generator shape): another id gives `VALIDATION` before the handler, never a 500 from Postgres.
- List through `defineListSearch` (rail `lijstquery`): one sort `nieuwste` (`created_at desc, id desc`), no filters, cursor keys
  `[MAX_TIMESTAMP_LENGTH, MAX_ID_LENGTH]`, `pageSize` `CUSTOMER_LIMITS.pageSize` (= `DEFAULT_PAGE_SIZE`, 25); `q` searches in `name`
  with `containsPattern` (`%` and `_` literal), like the files list.

**Error order** (`docs/gouden-pad.md`, "Padparameters en foutvolgorde"; `routeHandler` in `src/core/api/http/create-app.ts`):
session (`UNAUTHENTICATED`) → rate limit (`RATE_LIMITED`) → contract validation of body and `:id` (`VALIDATION`) → missing role
(`FORBIDDEN`) → permission (`FORBIDDEN`) → MFA (`MFA_REQUIRED`) → handler: own row (`NOT_FOUND`). No preliminary step, no external
call. A foreign id and an unknown id give the same status and code. Combined cases are AC-15.

**New error codes**: none.

## Integration

n/a — no external service.

## Copy the shape of

- `src/api/routes/files.ts` — `defineRoute`, cursor list with `decodeListCursor` and `containsPattern`, `NOT_FOUND` when the delete or update touches 0 rows.
- `src/shared/contracts/files.ts` — contract with `.strict()`, `defineListSearch` with one sort `nieuwste`.
- `scripts/kit/templates/contract.ts.tmpl` — the routes and the path parameter `z.uuid().pipe(<Brand>)`.
- `db/migrations/20261127120000_files.sql` — table pattern, column grants, policies, retention row.
- `db/tests/files.sql` — pgTAP per policy by name.
- `test/datapad/files-limits.int.test.ts` — equality of CHECK values and `src/shared/limits.ts`.
- `test/api/files.int.test.ts` — integration with `beginTestDb` and `asUser`, per forbidden role and admin without MFA.
- `src/api/privacy.ts` — exporter next to `filesExporter`.
- `src/web/features/files/queries.ts` — key factory, infinite list, mutations that invalidate the list.
- `src/web/features/files/files-page.tsx` — list page with `AsyncView`, `DataTable`, `EmptyState`, row actions, `ConfirmDialog`, focus after delete.
- `src/web/features/accounts/invite-dialog.tsx` — form in a `Dialog` through `<Form>` with server errors.
- `src/web/routes/_app/bestanden.tsx` — screen route with `guard()`; menu item in `src/web/lib/nav.ts`.
- `e2e/files.spec.ts` — e2e with axe at 375 and 1280 px.

## Reuse and UX

- **Existing components only**: `PageHeader`, `AsyncView`, `DataTable` (columns name, email address, created on), `EmptyState`,
  `Dialog` with `Form`, `FormField` with `Input` (name, email) and `Textarea` (note), `FormErrorSummary`, `Button` (`primary` for adding,
  `ghost` for the row actions, `busy` while saving), `ConfirmDialog` for deleting, toasts through `useToast().success`.
  No new component or variant.
- **One dialog for create and edit** (`src/web/features/customers/customer-dialog.tsx`): the edit dialog is prefilled with the row from
  the list (no extra `GET`). The form schema is the contract input with empty text for email and note: the form maps an empty
  (after trim) email or note to `null` before the request.
- **Formatting**: date through `format.date`; an empty email shows as empty cell.
- **Screen route** `/klanten` (`src/web/routes/_app/klanten.tsx`, `guard('customers:read')`), menu item in `src/web/lib/nav.ts` for
  everyone with `customers:read` (UI path Dutch like `/bestanden`).
- **States** on `/klanten`: loading (`AsyncView`), empty (`EmptyState`), error (`AsyncView`), busy (`busy` on the submit and confirm
  buttons), success (toast), stale (list again after every mutation; edit or delete of a customer deleted in the meantime → the
  `NOT_FOUND` text in the form or confirmation and the list again).
- **All visible text verbatim** (UI text stays Dutch until the UI language sets are built, R-CODE-10; screen texts in
  `src/web/copy/ui.ts`):

  | Place | Text |
  |---|---|
  | Menu item and page title | "Klanten" |
  | Button on the page | "Klant toevoegen" |
  | Dialog titles | "Klant toevoegen" / "Klant bewerken" |
  | Field labels | "Naam" / "E-mailadres" / "Notitie" |
  | Field description (email, note) | "Optioneel." |
  | Dialog buttons | "Opslaan" / "Annuleren" |
  | Column headers | "Naam" / "E-mailadres" / "Aangemaakt op" / "Acties" |
  | Next page (button / busy) | "Meer laden" / "Meer klanten laden…" |
  | Empty state | "Je hebt nog geen klanten." |
  | Row buttons | "Bewerken" / "Verwijderen" |
  | Confirmation title | "Klant verwijderen?" |
  | Confirmation text | ""{naam}" wordt definitief verwijderd. Dit kan niet ongedaan worden gemaakt." |
  | Toasts | "Klant toegevoegd." / "Klant opgeslagen." / "Klant verwijderd." |
  | Name empty | "Vul een naam in." |
  | Name too long | "Hooguit 200 tekens." |
  | Email invalid | "Vul een geldig e-mailadres in." |
  | Note too long | "Hooguit 2000 tekens." |

  Other messages (`NOT_FOUND`, `VALIDATION`, `RATE_LIMITED`) use the existing texts from `src/core/web/copy/errors.ts`.
- **Focus order and keyboard**: page title → add button → table (per row edit, delete) → "Meer laden". The dialog puts focus on the
  name field and gives it back to the opening button after closing; after a delete the focus goes to the table or the empty state
  (as on `/bestanden`). Everything works with Tab, Enter and Escape.

## Acceptance criteria

- **customers/AC-1** — Given a `user`, when they create a customer with a valid name, email and note, then the response is the
  customer with the trimmed name and `createdAt`, and it is the first item of `GET /api/customers`. Test: `test/api/customers.int.test.ts` (new)
- **customers/AC-2** — Given a create or update with an empty or whitespace-only name, a name of 201 characters, an invalid email or
  one of 255 characters, a note of 2001 characters or an empty or whitespace-only note, or a field outside the contract (also `ownerId`, `id` in the
  create body, `createdAt`), then `VALIDATION` and no row changes; exactly 200 characters of name and 2000 of note are allowed.
  Test: `test/api/customers.int.test.ts` (new)
- **customers/AC-3** — Given 3 customers of A, when A lists with `limit: 2`, then the newest two come first and the `nextCursor` gives
  the third, without duplicates or gaps; `q` finds a customer by part of the name and treats `%` and `_` literally. Test: `test/api/customers.int.test.ts` (new)
- **customers/AC-4** — Given an own customer, when the owner updates it with a new name and `email: null`, `note: null`, then the
  response and the list show the new values and `createdAt` is unchanged. Test: `test/api/customers.int.test.ts` (new)
- **customers/AC-5** — Given an own customer, when the owner deletes it, then it is no longer in the list; a second `DELETE` gives
  `NOT_FOUND`. Test: `test/api/customers.int.test.ts` (new)
- **customers/AC-6** — Given users A and B (and an admin with MFA as B) and a customer of A, when B updates or deletes that id, then
  the same HTTP status and code (`NOT_FOUND`) as for an unknown uuid, the row of A is unchanged and B's list does not contain it.
  Test: `test/api/customers.int.test.ts` (new)
- **customers/AC-7** — Given valid input, then an account without a role gets `FORBIDDEN` on all four routes, an admin without MFA
  `MFA_REQUIRED`, and a request without a session `UNAUTHENTICATED`; given a `user`, an `:id` that is not a uuid (`abc`, `..%2Fx`)
  gives `VALIDATION` on `PATCH` and `DELETE`. Test: `test/api/customers.int.test.ts` (new)
- **customers/AC-8** — Given the database, then every policy (`customers_select_own`, `customers_insert_own`, `customers_update_own`,
  `customers_delete_own`) is tested by name; B sees, changes and deletes 0 rows of A; an insert with the `owner_id` of someone else
  gives `42501`; `app_authenticated` has no privilege on `id`, `owner_id`, `created_at`. Test: `db/tests/customers.sql` (new)
- **customers/AC-9** — Given an account with customers, when its `better_auth."user"` row is deleted (cascade, also through
  `app.delete_account`), then its customers are gone and those of another account remain. Test: `db/tests/customers.sql` (new)
- **customers/AC-10** — Given the CHECK limits on `public.customers`, then name 200 and note 2000 and email 254 characters are
  accepted and one more is refused, equal to `CUSTOMER_LIMITS` and `MAX_EMAIL_LENGTH`. Test: `test/datapad/customers-limits.int.test.ts` (new)
- **customers/AC-11** — Given A and B with customers, when A requests `GET /api/me/export`, then `app.customers` holds exactly A's
  customers, oldest first, each as `{ name, email, note, createdAt }` (English keys, unlike the Dutch keys of the older exporter
  `bestanden`; `createdAt` ISO 8601 through `to_json(created_at) #>> '{}'`, `email` and `note` may be `null`), and none of B. Test: `test/api/customers-export.int.test.ts` (new)
- **customers/AC-12** — Given the page `/klanten`, then it shows the empty state without customers, the list with name, email and date
  with customers, creating through the dialog shows the toast "Klant toegevoegd.", editing opens the dialog prefilled and shows
  "Klant opgeslagen.", and deleting asks for confirmation first and then shows "Klant verwijderd."; an empty name, an invalid email
  or a note that is too long shows the message from "Reuse and UX" before any request. Test: `src/web/features/customers/customers-page.test.tsx` (new)
- **customers/AC-13** — Given `/klanten` at 375 and 1280 px, then no axe violations, and a user creates, edits and deletes a customer
  end to end. Test: `e2e/customers.spec.ts` (new)
- **customers/AC-14** — Given the roles `user` and `admin`, then `customers:read` and `customers:write` hold for both and for no other
  role, and the menu item "Klanten" points to `/klanten` for both, last in the menu (after "Bestanden"), and the page has the title
  "Klanten". Test: `src/web/features/customers/customers-nav.test.tsx` (new)
- **customers/AC-15** — Given combined errors on `PATCH /api/customers/:id` and `DELETE /api/customers/:id`, then: no session and an
  invalid `:id` → `UNAUTHENTICATED`; rate limit exceeded and an invalid `:id` → `RATE_LIMITED`; an account without a role and an
  invalid `:id` → `VALIDATION`; an admin without MFA and an invalid `:id` → `VALIDATION`; an account without a role and a valid
  unknown uuid → `FORBIDDEN`; an admin without MFA and the id of someone else's customer → `MFA_REQUIRED`; a `user` with the id of
  someone else's customer → `NOT_FOUND`. Test: `test/api/customers-error-order.int.test.ts` (new)

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Two customers with the same name or email | two rows; nothing is unique except `id` | — |
| Edit of a customer deleted in the meantime (other tab) | form shows the error text, list again | `NOT_FOUND` |
| Double `DELETE` (double click, two tabs) | second gives `NOT_FOUND` | `NOT_FOUND` |
| Name with only spaces | trimmed to empty | `VALIDATION` |
| Email with upper case | stored as given; no normalisation, no uniqueness | — |
| Cursor of another user or a tampered cursor | the cursor only positions; RLS and `owner_id` filter decide what is visible; a malformed cursor | `VALIDATION` |
| Account deleted | rows gone through the cascade | — |
| Admin opens `/klanten` | sees only their own customers | — |

## Also affects

- **Database**: `check:migrations`, `pnpm test:db` with pgTAP per policy (`db/tests/customers.sql`), the invariants (RLS forced, no
  TRUNCATE/REFERENCES/TRIGGER, retention row) in `db/tests/invarianten.sql` and `db/tests/migratiepoorten.sql` (FK with cascade), `pnpm db:generate`
  (`db/schema.snapshot.sql`, `src/api/db/schema.ts`), `db/ids.json` (`CustomerId`), `check:snapshot`.
- **Security suite** (tester): `test/security/resources.ts` with `routeClassificatie` `GET /customers` → `list`, `POST /customers` →
  `create`, `PATCH /customers/:id` → `update`, `DELETE /customers/:id` → `delete` (scope `eigenaar`, resource `customers`), and a
  `resources.customers` entry (table `public.customers`, samples with `name` first; `createTweede` holds `%` and `_`); the
  permission oracle lines in `test/security/fixtures.ts` if the suite demands them.
- **Permissions**: `src/shared/permissions.ts` (`customers:read`, `customers:write` for `user` and `admin`); the table-wide test in
  `src/shared/permissions.test.ts` covers every forbidden role automatically. The existing menu test `src/web/routes.test.tsx`
  lists the items per role exactly (`toStrictEqual`), so it must change: `['Home', 'Bestanden', 'Klanten']` for `user` and
  `['Home', 'Dashboard', 'Bestanden', 'Klanten']` for `admin`. The main session makes that change with the reason in the PR (R-TEST-02).
  Menu item: last in `src/web/lib/nav.ts`, permission `customers:read`, icon `Users` from `lucide-react` (already a dependency).
- **App**: `src/shared/ids.ts` (`CustomerId`), `src/shared/limits.ts` (`CUSTOMER_LIMITS`), `src/shared/contracts/index.ts`,
  `src/api/app.ts`, `src/api/privacy.ts` (exporter `customers`), `src/web/copy/ui.ts`, `src/web/lib/nav.ts`, `src/web/routeTree.gen.ts`
  (generated by the router plugin), `src/web/bundle-budget.ts` if every screen needs a budget entry.
- **Docs** (R-WORK-15): `docs/gouden-pad.md` names `/klanten` as the example of a plain owner resource next to `/bestanden`; a
  changelog fragment for apps ("Bij een update": new table, permissions and screen that an app removes if it does not want them).
- **Core**: none. No core file changes.
- **Roadmap**: none; this feature has no roadmap id.

## Out of scope

- Sharing customers, linking them to files or other resources, import or export as CSV.
- Search or sort controls in the UI (the API accepts `q` through `defineListSearch`; the screen shows none).
- A maximum number of customers per user (rate limit only); an audit row per change (as files, OV-14 of spec `files`).
- `updated_at`; a single-customer detail page or `GET /api/customers/:id`.

## Test plan

- **pgTAP** (tester, `db/tests/customers.sql`): AC-8, AC-9; plan before the first `set local role`, `set search_path = tap, public`.
- **Integration** (tester, real local stack): `test/api/customers.int.test.ts` (AC-1 to AC-7), `test/datapad/customers-limits.int.test.ts`
  (AC-10), `test/api/customers-export.int.test.ts` (AC-11), `test/api/customers-error-order.int.test.ts` (AC-15, combined errors);
  per forbidden role and admin without MFA.
- **Security suite**: `customers` in `test/security/resources.ts` (A-against-B checks generic).
- **Unit / component** (Vitest `web`): AC-12, AC-14.
- **E2E** (`e2e/customers.spec.ts`, axe at 375 and 1280 px): AC-13, in `pnpm ui:check`.
- `pnpm gate:fast` locally; `gate:slow` and the other required checks through CI evidence (`pnpm pr:verify <nr>`).

## Open questions

All decided by the task brief or, where it is silent, by the choice closest to the `files` resource.

- **OV-1 ✅ decided** — Built by hand in the generator shape, not with `pnpm new:resource`: the generator only reads `docs/specs/`
  (app specs) and a template spec lives in `docs/template/specs/`.
- **OV-2 ✅ decided** — Routes as the generator: list, create, `PATCH` (all three fields), `DELETE`; no single `GET` (the edit dialog uses
  the list row). Create and update return the customer (like `complete` of files returns the file).
- **OV-3 ✅ decided** — One sort `nieuwste`, cursor `(created_at, id)`, `q` on name, page size 25, no filters (as files).
- **OV-4 ✅ decided** — Email optional with `z.email()` and `MAX_EMAIL_LENGTH`; no uniqueness, no normalisation; empty form value → `null`.
- **OV-5 ✅ decided** — No limit per user and no audit (files has a limit only because of storage cost; OV-14 of spec `files`).
- **OV-6 ✅ decided** — GDPR export holds the customers (exporter `customers`, as files is in the export); deletion through the
  cascade, no eraser.
- **OV-7 ✅ decided** — UI path `/klanten` and Dutch UI text (R-CODE-10 transition); code, table and API in English.
