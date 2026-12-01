-- migrate:up
create function app.f() returns integer
  language sql security definer set search_path = ''
  as $$ select 1 $$;

-- migrate:down
drop function app.f();
