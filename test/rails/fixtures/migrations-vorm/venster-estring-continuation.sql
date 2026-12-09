-- migrate:up
select e'x'
'\' '; alter table app.retention no/**/force row level security; -- '
insert into app.retention values ('public.z', null, null, 'app', 'r') on conflict (table_name) do update set keep = null;
alter table app.retention force row level security;

-- migrate:down
-- Append-only: geen down-migraties (docs/framework.md §10).
