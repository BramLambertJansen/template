-- migrate:up
-- Audit row for clearing the second factor in the emergency command admin:create (spec accountbeheer, accounts/AC-37;
-- ADR 0051 points 1 and 2). No grant: only app_migrator runs it, as a member of app_definer, like app.register_role.
-- db_role gets its default (session_user) and so shows the script.
-- First the actor (42501), then the account (NOT_FOUND, also for null).
create function app.audit_second_factor_reset(p_user_id text) returns void
  language plpgsql volatile security definer set search_path = ''
  as $$
  begin
    if not (session_user = 'app_migrator' and app.current_user_id() is null) then
      raise exception 'FORBIDDEN' using errcode = '42501';
    end if;
    if not exists (select 1 from better_auth."user" u where u.id = p_user_id) then
      raise exception 'NOT_FOUND';
    end if;
    insert into app.audit_log (actor_id, action, target_type, target_id, request_id, details)
      values (null, 'core.account.reset_mfa', 'account', p_user_id, app.request_id(), '{}'::jsonb);
  end
  $$;

alter function app.audit_second_factor_reset(text) owner to app_definer;
revoke all on function app.audit_second_factor_reset(text) from public;

-- migrate:down
-- Append-only: no down migrations (docs/framework.md §10).
