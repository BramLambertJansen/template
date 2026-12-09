-- migrate:up
-- Delete account, second admin check (spec privacy, part C step 2, privacy/AC-20): after the last-admin lock,
-- app.delete_account checks app.is_mfa_admin() again. A call that waited for the lock while another transaction deleted
-- its actor or removed its admin role stops with FORBIDDEN (42501) before it changes anything. This relies on READ
-- COMMITTED in withUser: the check after the lock is a new statement in a volatile function and sees the commits made
-- while it waited. The body is otherwise that of 20261201130000_delete_account.sql (class client, R-DB-14).
-- create or replace keeps owner and grants; the lines after the function restate them (R-DB-09). Runs as app_migrator.

create or replace function app.delete_account(p_user_id text) returns void
  language plpgsql volatile security definer set search_path = ''
  as $$
  begin
    if not app.is_mfa_admin() then
      raise exception 'FORBIDDEN' using errcode = '42501';
    end if;
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('public.user_roles:last_admin'));
    -- Second check: the actor may have been deleted or lost its admin role while this call waited for the lock.
    if not app.is_mfa_admin() then
      raise exception 'FORBIDDEN' using errcode = '42501';
    end if;
    if not exists (select 1 from better_auth."user" u where u.id = p_user_id) then
      raise exception 'NOT_FOUND';
    end if;
    if p_user_id = app.current_user_id() then
      raise exception 'OWN_ACCOUNT';
    end if;
    insert into app.audit_log (actor_id, action, target_type, target_id, request_id, details)
      values (app.current_user_id(), 'core.account.delete', 'account', p_user_id, app.request_id(), '{}'::jsonb);
    -- Forms reset-password:* and 2fa-* (value = ID) and lifecycle:* (JSON object with userId). Only on value; the JSON
    -- branch in a case, so a non-JSON value is never cast.
    delete from better_auth.verification v
      where v.value = p_user_id
         or case
              when pg_catalog.pg_input_is_valid(v.value, 'jsonb')
                   and pg_catalog.jsonb_typeof(v.value::jsonb) = 'object'
                then (v.value::jsonb ->> 'userId') = p_user_id
              else false
            end;
    -- Cascades: sessions, accounts, twoFactor, public.user_roles (trigger user_roles_keep_one_admin: LAST_ADMIN),
    -- public.files (trigger to app.file_deletions) and app.mail_outbox.
    delete from better_auth."user" u where u.id = p_user_id;
    -- Safety net for an admin role other than admin.
    if not app.has_counted_beheer() then
      raise exception 'LAST_ADMIN' using detail = 'De laatste beheerder kan niet weg.';
    end if;
  end
  $$;

alter function app.delete_account(text) owner to app_definer;
revoke all on function app.delete_account(text) from public;
grant execute on function app.delete_account(text) to app_authenticated;

-- migrate:down
-- Append-only: no down migrations (docs/framework.md §10).
