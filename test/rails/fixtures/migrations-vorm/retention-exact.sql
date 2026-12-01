-- migrate:up
alter table app.retention no force row level security;
insert into app.retention values (
  'public.z', null, null, 'app', 'verdwijnt met het account (owner_id, on delete cascade)'
);
alter table app.retention force row level security;

-- migrate:down
-- Append-only: geen down-migraties (docs/framework.md §10).
