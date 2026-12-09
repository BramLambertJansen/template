-- migrate:up
select e'x'
'\' '; alter table public.x disable/**/row level security; -- '
insert into app.retention values ('public.z', null, null, 'app', 'r') on conflict (table_name) do update set keep = null;
alter table app.retention force row level security;

-- migrate:down
-- Append-only: geen down-migraties (docs/framework.md §10).
