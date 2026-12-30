-- migrate:up
alter table app.retention no force row level security;
insert into app.retention (table_name, time_column, keep, purger, reason) values (
  'public.z', null, null, 'app', 'kept; no select and no on conflict needed'
);
alter table app.retention force row level security;

-- migrate:down
-- Append-only: no down migrations (docs/framework.md §10).
