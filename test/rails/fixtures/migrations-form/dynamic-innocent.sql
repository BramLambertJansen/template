-- migrate:up
-- A comment about disable row level security does not count: it is not SQL.
do $$ begin execute 'select 1'; end $$;
comment on table public.x is 'row security is on';
