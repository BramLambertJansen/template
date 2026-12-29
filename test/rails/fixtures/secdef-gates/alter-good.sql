-- migrate:up
create function app.a() returns integer
  language sql security definer set search_path = ''
  as $$ select 1 $$;
alter function app.a() owner to app_definer;
create function app.plain() returns integer
  language sql set search_path = ''
  as $$ select 1 $$;
alter function app.plain() set search_path = public;
reset search_path;
