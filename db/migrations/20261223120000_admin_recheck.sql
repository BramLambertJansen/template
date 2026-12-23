-- migrate:up
-- Admin check around the lock public.user_roles:last_admin (spec rollenregister, "Admin check around the lock",
-- rollenregister/AC-18 to AC-22). A blocked or deactivated account is no admin, and the account functions check their actor
-- again after the lock: a call that waited while another transaction blocked, deactivated or demoted its actor stops with
-- FORBIDDEN (42501) before it changes anything. This relies on READ COMMITTED in withUser: the check after the lock is a
-- new statement in a volatile function and sees the commits made while it waited.
-- create or replace keeps owner app_definer and the grants of the earlier migrations (R-DB-09). Runs as app_migrator.

-- Admin with MFA: every admin role from app.roles, on an account that is neither blocked nor deactivated.
create or replace function app.is_mfa_admin() returns boolean
  language sql stable security definer set search_path = ''
  as $$
    select app.session_strength() = 'mfa'
       and exists (
         select 1
         from public.user_roles r
         join app.roles ro on ro.name = r.role
         join better_auth."user" u on u.id = r.user_id
         where r.user_id = app.current_user_id() and ro.beheer
           and u.blocked_at is null and u.deactivated_at is null
       )
  $$;

create or replace function app.set_account_blocked(p_user_id text, p_blocked boolean) returns void
  language plpgsql security definer set search_path = ''
  as $$
  declare
    v_blocked_at timestamptz;
  begin
    if not app.is_mfa_admin() then
      raise exception 'FORBIDDEN' using errcode = '42501';
    end if;
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('public.user_roles:last_admin'));
    -- Second check: the actor may have lost the right while this call waited for the lock.
    if not app.is_mfa_admin() then
      raise exception 'FORBIDDEN' using errcode = '42501';
    end if;
    select u.blocked_at into v_blocked_at from better_auth."user" u where u.id = p_user_id;
    if not found then
      raise exception 'NOT_FOUND';
    end if;
    if not p_blocked then
      if v_blocked_at is not null then
        update better_auth."user" set blocked_at = null where id = p_user_id;
        insert into app.audit_log (actor_id, action, target_type, target_id, request_id, details)
          values (app.current_user_id(), 'core.account.unblock', 'account', p_user_id, app.request_id(), '{}'::jsonb);
      end if;
      return;
    end if;
    if p_user_id = app.current_user_id() then
      raise exception 'OWN_ACCOUNT';
    end if;
    if not exists (
      select 1 from better_auth.account a where a."userId" = p_user_id and a."providerId" = 'credential'
    ) then
      raise exception 'ACCOUNT_INVITED';
    end if;
    if v_blocked_at is not null then
      return;
    end if;
    update better_auth."user"
      set blocked_at = pg_catalog.now(), session_version = session_version + 1
      where id = p_user_id;
    if not app.has_counted_beheer() then
      raise exception 'LAST_ADMIN' using detail = 'De laatste beheerder kan niet weg.';
    end if;
    insert into app.audit_log (actor_id, action, target_type, target_id, request_id, details)
      values (app.current_user_id(), 'core.account.block', 'account', p_user_id, app.request_id(), '{}'::jsonb);
  end
  $$;

create or replace function app.set_account_deactivated(p_user_id text, p_deactivated boolean) returns void
  language plpgsql security definer set search_path = ''
  as $$
  declare
    v_deactivated_at timestamptz;
  begin
    if not app.is_mfa_admin() then
      raise exception 'FORBIDDEN' using errcode = '42501';
    end if;
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('public.user_roles:last_admin'));
    -- Second check: the actor may have lost the right while this call waited for the lock.
    if not app.is_mfa_admin() then
      raise exception 'FORBIDDEN' using errcode = '42501';
    end if;
    select u.deactivated_at into v_deactivated_at from better_auth."user" u where u.id = p_user_id;
    if not found then
      raise exception 'NOT_FOUND';
    end if;
    if not exists (
      select 1 from better_auth.account a where a."userId" = p_user_id and a."providerId" = 'credential'
    ) then
      raise exception 'ACCOUNT_INVITED';
    end if;
    if not p_deactivated then
      if v_deactivated_at is not null then
        update better_auth."user" set deactivated_at = null where id = p_user_id;
        insert into app.audit_log (actor_id, action, target_type, target_id, request_id, details)
          values (app.current_user_id(), 'core.account.activate', 'account', p_user_id, app.request_id(), '{}'::jsonb);
      end if;
      return;
    end if;
    if p_user_id = app.current_user_id() then
      raise exception 'OWN_ACCOUNT';
    end if;
    if v_deactivated_at is not null then
      return;
    end if;
    update better_auth."user"
      set deactivated_at = pg_catalog.now(), session_version = session_version + 1
      where id = p_user_id;
    if not app.has_counted_beheer() then
      raise exception 'LAST_ADMIN' using detail = 'De laatste beheerder kan niet weg.';
    end if;
    insert into app.audit_log (actor_id, action, target_type, target_id, request_id, details)
      values (app.current_user_id(), 'core.account.deactivate', 'account', p_user_id, app.request_id(), '{}'::jsonb);
  end
  $$;

create or replace function app.assign_role(p_user_id text, p_role text) returns void
  language plpgsql security definer set search_path = ''
  as $$
  declare
    v_previous text;
    v_inserted boolean := false;
  begin
    if not app.is_mfa_admin()
       and not (session_user = 'app_migrator' and app.current_user_id() is null) then
      raise exception 'FORBIDDEN' using errcode = '42501';
    end if;
    -- A first role takes no last-admin lock, so an invitation never waits for it: the trigger does not run on an insert
    -- and an admin more cannot break the rule.
    if not exists (select 1 from public.user_roles r where r.user_id = p_user_id) then
      insert into public.user_roles (user_id, role) values (p_user_id, p_role)
        on conflict (user_id) do nothing;
      v_inserted := found;
    end if;
    -- A change of role, also when another transaction inserted the row first. Always the lock first, then the row, as in
    -- app.delete_account.
    if not v_inserted then
      perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('public.user_roles:last_admin'));
    end if;
    -- Second check: the actor may have lost the right while this call waited, for the lock or, in the insert, for another
    -- transaction that inserted the same row and then rolled back.
    if not app.is_mfa_admin()
       and not (session_user = 'app_migrator' and app.current_user_id() is null) then
      raise exception 'FORBIDDEN' using errcode = '42501';
    end if;
    if not v_inserted then
      select r.role into v_previous from public.user_roles r where r.user_id = p_user_id for update;
      insert into public.user_roles (user_id, role) values (p_user_id, p_role)
        on conflict (user_id) do update set role = excluded.role;
    end if;
    if v_previous is distinct from p_role then
      insert into app.audit_log (actor_id, action, target_type, target_id, request_id, details)
        values (
          app.current_user_id(), 'core.role.assign', 'account', p_user_id, app.request_id(),
          case when v_previous is null
            then pg_catalog.jsonb_build_object('role', p_role)
            else pg_catalog.jsonb_build_object('role', p_role, 'previous', v_previous)
          end
        );
    end if;
  end
  $$;

-- migrate:down
-- Append-only: no down migrations (docs/framework.md §10).
