-- migrate:up
alter table app.retention no force row level security;
insert into app.retention values ('public.z', null, null, 'app', 'r') /* /* */ ;
alter table app.retention force row level security;
*/ update app.retention set keep = null;

-- migrate:down
-- Append-only: no down migrations (docs/framework.md §10).
