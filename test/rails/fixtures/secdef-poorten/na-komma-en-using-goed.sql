-- migrate:up
create function app.a() returns void language sql security definer set search_path = '' as $$
  select 1 from public.a, public.foo;
$$;
create function app.b() returns void language sql security definer set search_path = '' as $$
  delete from public.a using public.foo;
$$;
create function app.c() returns void language sql security definer set search_path = '' as $$
  merge into public.a using public.foo on true when matched then do nothing;
$$;
create function app.d() returns void language sql security definer set search_path = '' as $$
  select 1 from public.a join public.b using (id);
  with c as (select 1 as x) select 1 from public.a, c;
$$;
alter function app.a() owner to app_definer;
alter function app.b() owner to app_definer;
alter function app.c() owner to app_definer;
alter function app.d() owner to app_definer;
