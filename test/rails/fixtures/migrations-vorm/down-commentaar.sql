-- migrate:up
create table public.x (id integer primary key);

-- migrate:down
-- Append-only: geen down-migraties (docs/framework.md §10).

/* ook blokcommentaar mag */
