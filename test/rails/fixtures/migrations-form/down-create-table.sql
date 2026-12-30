-- migrate:up
select 1;

-- migrate:down
-- A comment is allowed, the first SQL counts.

create table public.y (id integer primary key);
