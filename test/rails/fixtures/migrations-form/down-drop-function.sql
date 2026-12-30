-- migrate:up
create table public.x (id integer primary key);

-- migrate:down
drop function app.f();
