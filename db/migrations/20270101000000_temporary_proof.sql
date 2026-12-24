-- migrate:up
create table public.al_projects (id uuid primary key default gen_random_uuid(), name text not null);
alter table public.al_projects enable row level security;
alter table public.al_projects force row level security;
create table public.al_notes (
  id uuid primary key default gen_random_uuid(),
  owner_id text not null default app.current_user_id() references better_auth."user" (id) on delete cascade,
  project_id uuid not null references public.al_projects (id) on delete cascade,
  body text,
  created_at timestamptz not null default now()
);
alter table public.al_notes enable row level security;
alter table public.al_notes force row level security;
grant select, delete on public.al_notes to app_authenticated;
grant insert (project_id, body) on public.al_notes to app_authenticated;
grant update (body) on public.al_notes to app_authenticated;
create index al_notes_owner_idx on public.al_notes (owner_id);
create policy al_notes_update_own on public.al_notes for update to app_authenticated using (owner_id = (select app.current_user_id())) with check (owner_id = (select app.current_user_id()));
create policy al_notes_select_own on public.al_notes for select to app_authenticated using (owner_id = (select app.current_user_id()));
create policy al_notes_insert_own on public.al_notes for insert to app_authenticated with check (owner_id = (select app.current_user_id()));
create policy al_notes_delete_own on public.al_notes for delete to app_authenticated using (owner_id = (select app.current_user_id()));
grant select, delete on public.al_notes to app_definer;
create policy al_notes_definer_select on public.al_notes for select to app_definer using (true);
create policy al_notes_definer_delete on public.al_notes for delete to app_definer using (created_at < app.retention_cutoff('public.al_notes'));
alter table app.retention no force row level security;
insert into app.retention values ('public.al_notes', 'created_at', interval '1 hour', 'app', 'probe');
alter table app.retention force row level security;
create table public.al_events (
  id integer generated always as identity primary key,
  account_id text not null references better_auth."user" (id) on delete cascade,
  code text not null,
  created_at timestamptz not null default now()
);
alter table public.al_events enable row level security;
alter table public.al_events force row level security;
grant insert (account_id) on public.al_events to app_definer;
create policy al_events_definer_insert on public.al_events for insert to app_definer with check (true);
create function public.al_events_fill() returns trigger language plpgsql as $$ begin new.code := 'filled'; return new; end $$;
revoke all on function public.al_events_fill() from public;
create trigger al_events_fill before insert on public.al_events for each row execute function public.al_events_fill();
alter table public.al_events alter constraint al_events_account_id_fkey deferrable initially deferred;
create table public.al_a (id integer primary key, b integer not null);
create table public.al_b (id integer primary key, a integer not null references public.al_a (id) deferrable initially deferred);
alter table public.al_a add foreign key (b) references public.al_b (id) deferrable initially deferred;
alter table public.al_a enable row level security;
alter table public.al_a force row level security;
alter table public.al_b enable row level security;
alter table public.al_b force row level security;
alter table app.retention no force row level security;
insert into app.retention values
  ('public.al_a', null, null, 'app', 'probe'),
  ('public.al_b', null, null, 'app', 'probe'),
  ('public.al_events', null, null, 'app', 'probe'),
  ('public.al_projects', null, null, 'app', 'probe');
alter table app.retention force row level security;

-- migrate:down
