-- migrate:up
alter table app.retention no force row level security;
insert into app.retention values (
  'public.z', null, null, 'app', 'gone with the account'
) on conflict (table_name) do update set keep = interval '1 day';
alter table app.retention force row level security;

-- migrate:down
-- Append-only: no down migrations (docs/framework.md §10).
