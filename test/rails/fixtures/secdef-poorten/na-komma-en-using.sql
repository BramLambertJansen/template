-- migrate:up
create function app.a() returns void language sql security definer set search_path = '' as $$
  select 1 from public.a, foo;
$$;
create function app.b() returns void language sql security definer set search_path = '' as $$
  delete from public.a using foo;
$$;
create function app.c() returns void language sql security definer set search_path = '' as $$
  merge into public.a using foo on true when matched then do nothing;
$$;
alter function app.a() owner to app_definer;
alter function app.b() owner to app_definer;
alter function app.c() owner to app_definer;
