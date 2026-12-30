-- migrate:up
alter table app.retention no force row level security;
insert into app.retention values ('public.z', null, null, 'app', 'r') returning table_name as t$a$;
update app.retention set keep = interval '1 day' where table_name = 'app.audit_log'::regclass returning keep as k$a$;
alter table app.retention force row level security;

-- migrate:down
-- Append-only: no down migrations (docs/framework.md §10).
