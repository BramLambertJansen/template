-- migrate:up
-- Export of one's own data in format 2 (spec privacy, part D; ADR 0116): app.kit_export_me() (class client) gives the rows,
-- order and masking of app.export_me() under English names. Expand: app.export_me() stays for the API of before (R-DB-07),
-- a later contract migration drops it (OV-10).
-- No new right: app_definer reads the same columns as for app.export_me(). Runs as app_migrator.

create function app.kit_export_me() returns jsonb
  language plpgsql stable security definer set search_path = ''
  as $$
  declare
    v_user text := app.current_user_id();
    v_account jsonb;
  begin
    if v_user is null then
      raise exception 'UNAUTHENTICATED';
    end if;
    select pg_catalog.jsonb_build_object(
             'id', u.id,
             'name', u.name,
             'email', u.email,
             'createdAt', u."createdAt",
             'lastLoginAt', u.last_login_at,
             'role', (select r.role from public.user_roles r where r.user_id = u.id order by r.role limit 1))
      into v_account
      from better_auth."user" u
      where u.id = v_user;
    if v_account is null then
      raise exception 'UNAUTHENTICATED';
    end if;
    return pg_catalog.jsonb_build_object(
      'account', v_account,
      'sessions', coalesce((
        select pg_catalog.jsonb_agg(
                 pg_catalog.jsonb_build_object('createdAt', s."createdAt", 'userAgent', s."userAgent")
                 order by s."createdAt")
          from better_auth.session s
          where s."userId" = v_user), '[]'::jsonb),
      'mails', coalesce((
        select pg_catalog.jsonb_agg(
                 pg_catalog.jsonb_build_object(
                   'kind', m.kind,
                   'status', case
                               when m.failed_at is not null then 'failed'
                               when m.sent_at is not null then 'sent'
                               else 'queued'
                             end,
                   'createdAt', m.created_at)
                 order by m.created_at, m.id)
          from app.mail_outbox m
          where m.user_id = v_user), '[]'::jsonb),
      'audit', coalesce((
        select pg_catalog.jsonb_agg(
                 pg_catalog.jsonb_build_object(
                   'at', a.at,
                   'action', a.action,
                   'targetType', a.target_type,
                   'targetId', a.target_id,
                   'actor', case
                              when a.actor_id = v_user then 'self'
                              when a.actor_id is null then 'system'
                              else 'other'
                            end,
                   'details', case when a.actor_id = v_user then a.details else '{}'::jsonb end)
                 order by a.at, a.id)
          from app.audit_log a
          where a.actor_id = v_user
             or (a.target_type = 'account' and a.target_id = v_user)), '[]'::jsonb)
    );
  end;
  $$;

alter function app.kit_export_me() owner to app_definer;
revoke all on function app.kit_export_me() from public;
grant execute on function app.kit_export_me() to app_authenticated;

-- migrate:down
-- Append-only: no down migrations (docs/framework.md §10).
