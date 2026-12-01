-- migrate:up
-- Export van de eigen gegevens (spec privacy, deel B; ADR 0051 punt 10): app.export_me() (klasse client) leest alleen rijen van
-- app.current_user_id(). Auditregels van een andere actor of van het systeem staan erin zonder actor-ID en met details {}
-- (OV-8); mails zonder recipient en foutmelding; sessies met de ruwe user-agent (OV-7), zonder token. De allowlist van
-- app_definer op better_auth groeit met select op session("userId", "createdAt", "userAgent") (db/tests/invarianten.sql).
-- Draait als app_migrator.

grant select ("userId", "createdAt", "userAgent") on better_auth.session to app_definer;

create function app.export_me() returns jsonb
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
             'naam', u.name,
             'email', u.email,
             'aangemaakt', u."createdAt",
             'laatsteLogin', u.last_login_at,
             'rol', (select r.role from public.user_roles r where r.user_id = u.id order by r.role limit 1))
      into v_account
      from better_auth."user" u
      where u.id = v_user;
    if v_account is null then
      raise exception 'UNAUTHENTICATED';
    end if;
    return pg_catalog.jsonb_build_object(
      'account', v_account,
      'sessies', coalesce((
        select pg_catalog.jsonb_agg(
                 pg_catalog.jsonb_build_object('aangemaakt', s."createdAt", 'userAgent', s."userAgent")
                 order by s."createdAt")
          from better_auth.session s
          where s."userId" = v_user), '[]'::jsonb),
      'mails', coalesce((
        select pg_catalog.jsonb_agg(
                 pg_catalog.jsonb_build_object(
                   'soort', m.kind,
                   'status', case
                               when m.failed_at is not null then 'failed'
                               when m.sent_at is not null then 'sent'
                               else 'queued'
                             end,
                   'aangemaakt', m.created_at)
                 order by m.created_at, m.id)
          from app.mail_outbox m
          where m.user_id = v_user), '[]'::jsonb),
      'audit', coalesce((
        select pg_catalog.jsonb_agg(
                 pg_catalog.jsonb_build_object(
                   'tijd', a.at,
                   'actie', a.action,
                   'doeltype', a.target_type,
                   'doelId', a.target_id,
                   'actor', case
                              when a.actor_id = v_user then 'zelf'
                              when a.actor_id is null then 'systeem'
                              else 'ander'
                            end,
                   'details', case when a.actor_id = v_user then a.details else '{}'::jsonb end)
                 order by a.at, a.id)
          from app.audit_log a
          where a.actor_id = v_user
             or (a.target_type = 'account' and a.target_id = v_user)), '[]'::jsonb)
    );
  end;
  $$;

alter function app.export_me() owner to app_definer;
revoke all on function app.export_me() from public;
grant execute on function app.export_me() to app_authenticated;

-- migrate:down
-- Append-only: geen down-migraties (docs/framework.md §10).
