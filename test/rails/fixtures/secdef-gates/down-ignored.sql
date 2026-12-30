-- migrate:up
create function app.f() returns integer
  language sql security definer set search_path = ''
  as $$ select 1 $$;
alter function app.f() owner to app_definer;

-- migrate:down
create function app.g() returns integer
  language sql security definer set search_path = public
  as $$ select 1 $$;
drop function app.f();
