-- migrate:up
alter table app.retention no force row level security;
insert into app.retention values ('public.z', null, null, 'app', 'r'::"t'") on conflict (table_name) do update set reason = 'x';
alter table app.retention force row level security;

-- migrate:down
-- Append-only: no down migrations (docs/framework.md §10).
