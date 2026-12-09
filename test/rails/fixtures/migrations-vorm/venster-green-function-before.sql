-- migrate:up
create function app.hulp(x text) returns text language plpgsql as $$
begin
  /* outer /* nested */ still comment */
  return $1 || 'it''s' || x;
end;
$$;
alter table app.retention no force row level security;
insert into app.retention values ('public.z', null, null, 'app', 'r');
alter table app.retention force row level security;

-- migrate:down
-- Append-only: geen down-migraties (docs/framework.md §10).
