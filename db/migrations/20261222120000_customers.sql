-- migrate:up
-- Customers (spec docs/template/specs/customers.md): the own customers of a user (name, email address, note). Table pattern:
-- db/migrations/20261127120000_files.sql. Nothing else reads these rows: no security definer, no trigger, no function.

-- The limits 200, 2000 and 254 are CUSTOMER_LIMITS.nameMax, CUSTOMER_LIMITS.noteMax (src/shared/limits.ts) and
-- MAX_EMAIL_LENGTH (src/core/shared/limits.ts); test/datapad/customers-limits.int.test.ts keeps them equal. The full
-- format check of the email address is the contract's z.email(); the CHECK is the last line of defence.
create table public.customers (
  id uuid not null default gen_random_uuid() primary key,
  owner_id text not null default app.current_user_id() references better_auth."user" (id) on delete cascade,
  name text not null,
  email text,
  note text,
  created_at timestamptz not null default now(),
  constraint customers_name_length check (char_length(btrim(name)) >= 1 and char_length(name) <= 200),
  constraint customers_email_shape check (email is null or (char_length(email) <= 254 and position('@' in email) > 1)),
  constraint customers_note_length check (note is null or (char_length(note) >= 1 and char_length(note) <= 2000))
);
create index customers_owner_created_idx on public.customers (owner_id, created_at desc, id desc);
alter table public.customers enable row level security;
alter table public.customers force row level security;

-- Insert and update only on the fields of the spec, never on id, owner_id or created_at.
grant select, delete on public.customers to app_authenticated;
grant insert (name, email, note) on public.customers to app_authenticated;
grant update (name, email, note) on public.customers to app_authenticated;

create policy customers_select_own on public.customers
  for select to app_authenticated using (owner_id = (select app.current_user_id()));
create policy customers_insert_own on public.customers
  for insert to app_authenticated with check (owner_id = (select app.current_user_id()));
create policy customers_update_own on public.customers
  for update to app_authenticated
  using (owner_id = (select app.current_user_id())) with check (owner_id = (select app.current_user_id()));
create policy customers_delete_own on public.customers
  for delete to app_authenticated using (owner_id = (select app.current_user_id()));

-- Retention catalogue (R-DB-17): FORCE temporarily off, only this row, FORCE on again.
alter table app.retention no force row level security;
insert into app.retention values
  ('public.customers', null, null, 'app',
   'as long as the account exists; the cascade on better_auth."user" deletes the rows');
alter table app.retention force row level security;

-- migrate:down
-- Append-only: no down migrations (docs/framework.md §10).
