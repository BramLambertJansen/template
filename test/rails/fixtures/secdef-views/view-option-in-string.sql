-- A string in the select is not an option: this is a definer view without barrier, filter and owner.
create view app.v as select 'with (security_invoker) as' as x, r.role from public.user_roles r;
