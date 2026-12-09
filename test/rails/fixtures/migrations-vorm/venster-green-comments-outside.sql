-- migrate:up
-- note before the window
/* block note before the window */
alter table app.retention no force row level security;
insert into app.retention values ('public.z', null, null, 'app', 'has /* and -- and ; and " and $a$ inside');
alter table app.retention force row level security;
-- note after the window
/* block note after the window */

-- migrate:down
-- Append-only: geen down-migraties (docs/framework.md §10).
