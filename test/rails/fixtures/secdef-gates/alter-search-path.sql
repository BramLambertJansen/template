-- migrate:up
create function app.a() returns integer
  language sql security definer set search_path = ''
  as $$ select 1 $$;
alter function app.a() owner to app_definer;
alter function app.a() set search_path = public;
alter function app.a() set search_path = '';
alter function app.a() reset search_path;
alter function app.a() reset all;
alter routine app.a() set search_path to public;
reset search_path;
