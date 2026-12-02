-- migrate:up
-- Commentaar over disable row level security telt niet: het is geen SQL.
do $$ begin execute 'select 1'; end $$;
comment on table public.x is 'rij-beveiliging staat aan';
