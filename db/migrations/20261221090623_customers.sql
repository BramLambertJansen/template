-- migrate:up
-- Resource customers (spec docs/template/specs/customers.md), made by pnpm new:resource.
-- A table with an owner (security review docs/reviews/2026-10-10-tabelpatroon.md): a user sees and changes
-- only their own rows; an admin has no extra rights (no admin policy).
-- The CHECK limits equal CUSTOMER_NAME_MAX_LENGTH, MAX_EMAIL_LENGTH and CUSTOMER_NOTE_MAX_LENGTH (customers/AC-11).

create table public.customers (
  id uuid primary key default gen_random_uuid(),
  owner_id text not null default app.current_user_id() references better_auth."user" (id) on delete cascade,
  name text not null,
  email text,
  note text,
  created_at timestamptz not null default now(),
  constraint customers_name_length check (char_length(btrim(name)) between 1 and 200),
  constraint customers_email_length check (email is null or char_length(email) <= 254),
  constraint customers_note_length check (note is null or char_length(note) <= 2000)
);
-- The list: own rows, newest first (created_at desc, id desc); the leading owner_id also serves the cascade.
create index customers_owner_created_idx on public.customers (owner_id, created_at desc, id desc);
alter table public.customers enable row level security;
alter table public.customers force row level security;

-- Insert and update only on the fields from the spec, never on id, owner_id or created_at (review A1/A2).
grant select, delete on public.customers to app_authenticated;
grant insert (name, email, note), update (name, email, note) on public.customers to app_authenticated;

create policy customers_select_own on public.customers
  for select to app_authenticated using (owner_id = (select app.current_user_id()));
create policy customers_insert_own on public.customers
  for insert to app_authenticated with check (owner_id = (select app.current_user_id()));
create policy customers_update_own on public.customers
  for update to app_authenticated
  using (owner_id = (select app.current_user_id())) with check (owner_id = (select app.current_user_id()));
create policy customers_delete_own on public.customers
  for delete to app_authenticated using (owner_id = (select app.current_user_id()));

-- Retention catalogue (spec achtergrondtaken, OV-A5; invariant in db/tests/invarianten.sql): the table goes with the account.
-- app.retention is under FORCE RLS without an insert policy; FORCE is off only within this migration transaction.
alter table app.retention no force row level security;
insert into app.retention values (
  'public.customers', null, null, 'app', 'verdwijnt met het account (owner_id, on delete cascade)'
);
alter table app.retention force row level security;

-- migrate:down
-- Append-only: no down migrations (docs/framework.md §10).
