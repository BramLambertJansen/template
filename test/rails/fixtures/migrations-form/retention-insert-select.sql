-- migrate:up
alter table app.retention no force row level security;
insert into app.retention
  select 'public.z'::regclass, null, null, 'app', 'gone with the account';
alter table app.retention force row level security;

-- migrate:down
-- Append-only: no down migrations (docs/framework.md §10).
