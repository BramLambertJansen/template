-- migrate:up
create function app.a() returns integer
  language sql security definer set search_path = '', public
  as $$ select 1 $$;
create function app.b() returns integer
  language sql security definer set search_path to '', public
  as $$ select 1 $$;
create function app.c() returns integer
  language sql security definer set search_path = ''
  as $$ select 1 $$;
alter function app.a() owner to app_definer;
alter function app.b() owner to app_definer;
alter function app.c() owner to app_definer;
