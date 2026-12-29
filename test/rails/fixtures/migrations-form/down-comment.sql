-- migrate:up
create table public.x (id integer primary key);

-- migrate:down
-- Append-only: no down migrations (docs/framework.md §10).

/* a block comment is allowed too */
