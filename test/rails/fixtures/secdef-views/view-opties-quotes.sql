-- Postgres reads 'false', f and "0" as false: these are definer views without barrier.
create view app.a with (security_invoker = 'false') as
  select r.role from public.user_roles r where (select app.is_mfa_admin());
alter view app.a owner to app_definer;
create view app.b with (security_invoker = f, security_barrier = 'f') as
  select r.role from public.user_roles r where (select app.is_mfa_admin());
alter view app.b owner to app_definer;
