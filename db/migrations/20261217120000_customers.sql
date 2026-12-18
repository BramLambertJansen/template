-- migrate:up
-- Customers (spec docs/template/specs/customers.md): the customers a user keeps, per owner. Table pattern as public.files
-- (docs/reviews/2026-10-10-tabelpatroon.md); nothing purges these rows on a schedule, they go with the account.

-- The limits 200, 254 and 2000 are CUSTOMER_LIMITS.maxNameLength, MAX_EMAIL_LENGTH and CUSTOMER_LIMITS.maxNoteLength
-- (src/shared/limits.ts); test/datapad/customers-limits.int.test.ts keeps them equal.
create table public.customers (
  id uuid not null default gen_random_uuid() primary key,
  owner_id text not null default app.current_user_id() references better_auth."user" (id) on delete cascade,
  name text not null,
  email text,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint customers_name_length check (char_length(name) >= 1 and char_length(name) <= 200),
  -- No control characters (C0, DEL and C1); the same rule is in src/shared/contracts/customers.ts.
  constraint customers_name_no_control check (name !~ '[\u0001-\u001f\u007f-\u009f]'),
  constraint customers_email_length check (email is null or (char_length(email) >= 1 and char_length(email) <= 254)),
  constraint customers_note_length check (note is null or (char_length(note) >= 1 and char_length(note) <= 2000))
);
create index customers_owner_created_idx on public.customers (owner_id, created_at desc, id desc);
alter table public.customers enable row level security;
alter table public.customers force row level security;

-- Insert and update only on the fields of the spec, never on id, owner_id or created_at.
grant select, delete on public.customers to app_authenticated;
grant insert (name, email, note) on public.customers to app_authenticated;
grant update (name, email, note, updated_at) on public.customers to app_authenticated;

create policy customers_select_own on public.customers
  for select to app_authenticated using (owner_id = (select app.current_user_id()));
create policy customers_insert_own on public.customers
  for insert to app_authenticated with check (owner_id = (select app.current_user_id()));
create policy customers_update_own on public.customers
  for update to app_authenticated
  using (owner_id = (select app.current_user_id())) with check (owner_id = (select app.current_user_id()));
create policy customers_delete_own on public.customers
  for delete to app_authenticated using (owner_id = (select app.current_user_id()));

-- Retention catalogue (R-DB-17): FORCE off for a moment, only this row, FORCE on again.
alter table app.retention no force row level security;
insert into app.retention values
  ('public.customers', null, null, 'app', 'with the account (owner_id, on delete cascade)');
alter table app.retention force row level security;

-- migrate:down
-- Append-only: no down migrations (docs/framework.md §10).
