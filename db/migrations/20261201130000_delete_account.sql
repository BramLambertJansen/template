-- migrate:up
-- Account verwijderen (spec privacy, deel C; ADR 0051 punt 11): app.delete_account(p_user_id) (klasse client) verwijdert een
-- ander account volledig, in de transactie van de aanroeper; de verwijderaars van de app draaien daarna in dezelfde tx
-- (src/core/api/privacy/index.ts). De allowlist van app_definer op better_auth groeit met delete op "user" en verification en
-- select op verification("value"), precies ADR 0051 Gevolgen; nooit identifier (R-DB-14, db/tests/invarianten.sql).
-- Draait als app_migrator.

grant delete on better_auth."user" to app_definer;
grant delete on better_auth.verification to app_definer;
grant select ("value") on better_auth.verification to app_definer;

create function app.delete_account(p_user_id text) returns void
  language plpgsql volatile security definer set search_path = ''
  as $$
  begin
    if not app.is_mfa_admin() then
      raise exception 'FORBIDDEN' using errcode = '42501';
    end if;
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('public.user_roles:last_admin'));
    if not exists (select 1 from better_auth."user" u where u.id = p_user_id) then
      raise exception 'NOT_FOUND';
    end if;
    if p_user_id = app.current_user_id() then
      raise exception 'OWN_ACCOUNT';
    end if;
    insert into app.audit_log (actor_id, action, target_type, target_id, request_id, details)
      values (app.current_user_id(), 'core.account.delete', 'account', p_user_id, app.request_id(), '{}'::jsonb);
    -- Vormen reset-password:* en 2fa-* (value = ID) en lifecycle:* (JSON-object met userId). Alleen op value; de JSON-tak in een
    -- case, zodat een niet-JSON-waarde nooit wordt omgezet.
    delete from better_auth.verification v
      where v.value = p_user_id
         or case
              when pg_catalog.pg_input_is_valid(v.value, 'jsonb')
                   and pg_catalog.jsonb_typeof(v.value::jsonb) = 'object'
                then (v.value::jsonb ->> 'userId') = p_user_id
              else false
            end;
    -- Cascades: sessies, accounts, twoFactor, public.user_roles (trigger user_roles_keep_one_admin: LAST_ADMIN), public.files
    -- (trigger naar app.file_deletions) en app.mail_outbox.
    delete from better_auth."user" u where u.id = p_user_id;
    -- Vangnet voor een beheerrol buiten admin.
    if not app.has_counted_beheer() then
      raise exception 'LAST_ADMIN' using detail = 'De laatste beheerder kan niet weg.';
    end if;
  end
  $$;

alter function app.delete_account(text) owner to app_definer;
revoke all on function app.delete_account(text) from public;
grant execute on function app.delete_account(text) to app_authenticated;

-- migrate:down
-- Append-only: geen down-migraties (docs/framework.md §10).
