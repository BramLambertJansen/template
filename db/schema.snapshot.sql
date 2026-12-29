--
-- PostgreSQL database dump
--


-- Dumped from database version 17.12 (Debian 17.12-1.pgdg12+1)
-- Dumped by pg_dump version 17.12 (Debian 17.12-1.pgdg12+1)

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: app; Type: SCHEMA; Schema: -; Owner: app_migrator
--

CREATE SCHEMA app;


ALTER SCHEMA app OWNER TO app_migrator;

--
-- Name: better_auth; Type: SCHEMA; Schema: -; Owner: app_migrator
--

CREATE SCHEMA better_auth;


ALTER SCHEMA better_auth OWNER TO app_migrator;

--
-- Name: assert_roles_registered(); Type: FUNCTION; Schema: app; Owner: app_definer
--

CREATE FUNCTION app.assert_roles_registered() RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  declare
    v_role text;
  begin
    select r.role into v_role
      from public.user_roles r
      where not exists (select 1 from app.roles ro where ro.name = r.role)
      order by r.role
      limit 1;
    if found then
      raise exception 'registreer eerst rol %', v_role using errcode = 'P0001';
    end if;
  end
  $$;


ALTER FUNCTION app.assert_roles_registered() OWNER TO app_definer;

--
-- Name: assign_role(text, text); Type: FUNCTION; Schema: app; Owner: app_definer
--

CREATE FUNCTION app.assign_role(p_user_id text, p_role text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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


ALTER FUNCTION app.assign_role(p_user_id text, p_role text) OWNER TO app_definer;

--
-- Name: audit(text, text, text, jsonb); Type: FUNCTION; Schema: app; Owner: app_definer
--

CREATE FUNCTION app.audit(p_action text, p_target_type text, p_target_id text, p_details jsonb) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  begin
    if app.current_user_id() is null then
      raise exception 'FORBIDDEN' using errcode = '42501';
    end if;
    if p_action like 'core.%' or p_target_type = 'account' then
      raise exception 'voorbehouden actie of doeltype' using errcode = '22023';
    end if;
    insert into app.audit_log (actor_id, action, target_type, target_id, request_id, details)
      values (app.current_user_id(), p_action, p_target_type, p_target_id, app.request_id(), p_details);
  end
  $$;


ALTER FUNCTION app.audit(p_action text, p_target_type text, p_target_id text, p_details jsonb) OWNER TO app_definer;

--
-- Name: audit_account_action(text, text); Type: FUNCTION; Schema: app; Owner: app_definer
--

CREATE FUNCTION app.audit_account_action(p_action text, p_target_id text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  begin
    if not app.is_mfa_admin() then
      raise exception 'FORBIDDEN' using errcode = '42501';
    end if;
    if p_action is null or p_action not in (
      'core.account.invite', 'core.account.reinvite', 'core.account.revoke', 'core.account.reset_link'
    ) then
      raise exception 'onbekende accountactie' using errcode = '22023';
    end if;
    insert into app.audit_log (actor_id, action, target_type, target_id, request_id, details)
      values (app.current_user_id(), p_action, 'account', p_target_id, app.request_id(), '{}'::jsonb);
  end
  $$;


ALTER FUNCTION app.audit_account_action(p_action text, p_target_id text) OWNER TO app_definer;

--
-- Name: audit_log_guard(); Type: FUNCTION; Schema: app; Owner: app_definer
--

CREATE FUNCTION app.audit_log_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
  begin
    raise exception 'audit log is append-only' using errcode = '42501';
  end
  $$;


ALTER FUNCTION app.audit_log_guard() OWNER TO app_definer;

--
-- Name: audit_log_guard_delete(); Type: FUNCTION; Schema: app; Owner: app_definer
--

CREATE FUNCTION app.audit_log_guard_delete() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
  begin
    if old.at >= app.retention_cutoff('app.audit_log') then
      raise exception 'audit log is append-only' using errcode = '42501';
    end if;
    return old;
  end
  $$;


ALTER FUNCTION app.audit_log_guard_delete() OWNER TO app_definer;

--
-- Name: audit_second_factor_reset(text); Type: FUNCTION; Schema: app; Owner: app_definer
--

CREATE FUNCTION app.audit_second_factor_reset(p_user_id text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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


ALTER FUNCTION app.audit_second_factor_reset(p_user_id text) OWNER TO app_definer;

--
-- Name: claim_file_deletions(integer, integer); Type: FUNCTION; Schema: app; Owner: app_definer
--

CREATE FUNCTION app.claim_file_deletions(p_limit integer, p_min_age_seconds integer) RETURNS SETOF text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  begin
    if p_limit is null or p_limit < 1 or p_limit > 100 then
      raise exception 'limit buiten 1 … 100' using errcode = '22023';
    end if;
    if p_min_age_seconds is null or p_min_age_seconds < 0 or p_min_age_seconds > 900 then
      raise exception 'minimale leeftijd buiten 0 … 900 seconden' using errcode = '22023';
    end if;
    return query
      update app.file_deletions d
        set claimed_until = pg_catalog.now() + interval '600 seconds',
            attempts = d.attempts + 1
      where d.storage_key in (
        select c.storage_key from app.file_deletions c
        where (c.claimed_until is null or c.claimed_until <= pg_catalog.now())
          and c.queued_at <= pg_catalog.now() - p_min_age_seconds * interval '1 second'
        order by c.queued_at, c.storage_key
        limit p_limit
        for update skip locked
      )
      returning d.storage_key;
  end
  $$;


ALTER FUNCTION app.claim_file_deletions(p_limit integer, p_min_age_seconds integer) OWNER TO app_definer;

--
-- Name: claim_mail(integer, integer, integer); Type: FUNCTION; Schema: app; Owner: app_definer
--

CREATE FUNCTION app.claim_mail(p_limit integer, p_lease_seconds integer, p_max_attempts integer) RETURNS TABLE(id bigint, kind text, user_id text, recipient text, attempts integer)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  #variable_conflict use_column
  begin
    if p_limit is null or p_limit < 1 or p_lease_seconds is null or p_lease_seconds < 1
       or p_max_attempts is null or p_max_attempts < 1 then
      raise exception 'ongeldige parameter' using errcode = '22023';
    end if;
    with exhausted as (
      select x.id from app.mail_outbox x
      where x.sent_at is null and x.failed_at is null and x.attempts >= p_max_attempts
        and (x.locked_until is null or x.locked_until <= pg_catalog.now())
      for update skip locked
    )
    update app.mail_outbox m
      set failed_at = pg_catalog.now(), last_error = 'INTERNAL_ERROR', recipient = null, locked_until = null
      from exhausted e
      where m.id = e.id;
    return query
      with picked as (
        select x.id from app.mail_outbox x
        where x.sent_at is null and x.failed_at is null and x.attempts < p_max_attempts
          and x.send_after <= pg_catalog.now()
          and (x.locked_until is null or x.locked_until <= pg_catalog.now())
        order by x.send_after, x.id
        limit p_limit
        for update skip locked
      )
      update app.mail_outbox m
        set locked_until = pg_catalog.now() + pg_catalog.make_interval(secs => p_lease_seconds), attempts = m.attempts + 1
        from picked p
        where m.id = p.id
        returning m.id, m.kind, m.user_id, m.recipient, m.attempts;
  end
  $$;


ALTER FUNCTION app.claim_mail(p_limit integer, p_lease_seconds integer, p_max_attempts integer) OWNER TO app_definer;

--
-- Name: claim_one_time_use(text, integer); Type: FUNCTION; Schema: app; Owner: app_definer
--

CREATE FUNCTION app.claim_one_time_use(p_key text, p_ttl_seconds integer) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
  declare
    v_claimed boolean;
  begin
    if p_key is null or pg_catalog.length(p_key) > 200 or p_key !~ '^[a-z][a-z-]*:.+$' then
      raise exception 'ongeldige sleutel' using errcode = '22023';
    end if;
    if p_ttl_seconds is null or p_ttl_seconds < 1 or p_ttl_seconds > 3600 then
      raise exception 'ongeldige geldigheid' using errcode = '22023';
    end if;
    insert into app.one_time_use (key, expires_at)
      values (p_key, pg_catalog.now() + pg_catalog.make_interval(secs => p_ttl_seconds))
      on conflict (key) do update
        set expires_at = excluded.expires_at
        where one_time_use.expires_at <= pg_catalog.now()
      returning true into v_claimed;
    return coalesce(v_claimed, false);
  end
  $_$;


ALTER FUNCTION app.claim_one_time_use(p_key text, p_ttl_seconds integer) OWNER TO app_definer;

--
-- Name: consume_rate_limit(text, integer, integer); Type: FUNCTION; Schema: app; Owner: app_definer
--

CREATE FUNCTION app.consume_rate_limit(p_bucket text, p_window_seconds integer, p_max integer) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  declare
    v_user text := app.current_user_id();
    v_window interval;
    v_start timestamptz;
    v_hits integer;
  begin
    if v_user is null then
      raise exception 'FORBIDDEN' using errcode = '42501';
    end if;
    if p_window_seconds is null or p_window_seconds <= 0 or p_max is null or p_max <= 0
       or p_bucket is null or p_bucket = '' or pg_catalog.strpos(p_bucket, ':') > 0 then
      raise exception 'ongeldige rate limit' using errcode = '22023';
    end if;
    v_window := pg_catalog.make_interval(secs => p_window_seconds);
    insert into app.rate_limits (key, window_start, hits)
      values (p_bucket || ':' || v_user, pg_catalog.now(), 1)
      on conflict (key) do update
        set window_start = case when rate_limits.window_start + v_window <= pg_catalog.now()
                                then pg_catalog.now() else rate_limits.window_start end,
            hits = case when rate_limits.window_start + v_window <= pg_catalog.now()
                        then 1 else rate_limits.hits + 1 end
      returning window_start, hits into v_start, v_hits;
    if v_hits <= p_max then
      return 0;
    end if;
    return greatest(1, pg_catalog.ceil(pg_catalog.date_part('epoch', v_start + v_window - pg_catalog.now()))::integer);
  end
  $$;


ALTER FUNCTION app.consume_rate_limit(p_bucket text, p_window_seconds integer, p_max integer) OWNER TO app_definer;

--
-- Name: current_user_id(); Type: FUNCTION; Schema: app; Owner: app_migrator
--

CREATE FUNCTION app.current_user_id() RETURNS text
    LANGUAGE sql STABLE
    RETURN NULLIF(current_setting('app.user_id'::text, true), ''::text);


ALTER FUNCTION app.current_user_id() OWNER TO app_migrator;

--
-- Name: delete_account(text); Type: FUNCTION; Schema: app; Owner: app_definer
--

CREATE FUNCTION app.delete_account(p_user_id text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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


ALTER FUNCTION app.delete_account(p_user_id text) OWNER TO app_definer;

--
-- Name: enqueue_file_deletion(); Type: FUNCTION; Schema: app; Owner: app_definer
--

CREATE FUNCTION app.enqueue_file_deletion() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  begin
    insert into app.file_deletions (storage_key) values (old.storage_key)
      on conflict (storage_key) do nothing;
    return null;
  end
  $$;


ALTER FUNCTION app.enqueue_file_deletion() OWNER TO app_definer;

--
-- Name: enqueue_mail(text, text); Type: FUNCTION; Schema: app; Owner: app_definer
--

CREATE FUNCTION app.enqueue_mail(p_kind text, p_user_id text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  begin
    if app.current_user_id() is null then
      raise exception 'FORBIDDEN' using errcode = '42501';
    end if;
    if p_kind is null or p_kind not in ('core.invitation', 'core.password_reset') then
      raise exception 'onbekende mailsoort' using errcode = '22023';
    end if;
    if p_kind like 'core.%' and not app.is_mfa_admin() then
      raise exception 'FORBIDDEN' using errcode = '42501';
    end if;
    perform pg_catalog.pg_advisory_xact_lock(1835100524, pg_catalog.hashtext(p_user_id));
    -- Dubbel (OV-6): één atomaire opdracht. Een geclaimde rij (geldige lease) en een rij op de grens van de pogingen tellen
    -- niet als wachtend; attempts blijft staan (claim-identiteit, OV-12). Geen `into`: er kunnen twee wachtende rijen zijn
    -- (geclaimde rij plus herinvite, daarna verloopt de lease); found volstaat.
    update app.mail_outbox m
      set send_after = pg_catalog.now()
      where m.user_id = p_user_id and m.kind = p_kind and m.sent_at is null and m.failed_at is null
        and (m.locked_until is null or m.locked_until <= pg_catalog.now()) and m.attempts < 5;
    if found then
      return;
    end if;
    -- Een onbekende p_user_id faalt hier op de foreign key (23503).
    insert into app.mail_outbox (kind, user_id) values (p_kind, p_user_id);
  end
  $$;


ALTER FUNCTION app.enqueue_mail(p_kind text, p_user_id text) OWNER TO app_definer;

--
-- Name: export_me(); Type: FUNCTION; Schema: app; Owner: app_definer
--

CREATE FUNCTION app.export_me() RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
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


ALTER FUNCTION app.export_me() OWNER TO app_definer;

--
-- Name: finish_file_deletion(text); Type: FUNCTION; Schema: app; Owner: app_definer
--

CREATE FUNCTION app.finish_file_deletion(p_key text) RETURNS void
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
    delete from app.file_deletions where storage_key = p_key
  $$;


ALTER FUNCTION app.finish_file_deletion(p_key text) OWNER TO app_definer;

--
-- Name: has_counted_beheer(); Type: FUNCTION; Schema: app; Owner: app_definer
--

CREATE FUNCTION app.has_counted_beheer() RETURNS boolean
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
    select exists (
      select 1
      from public.user_roles r
      join app.roles ro on ro.name = r.role
      join better_auth."user" u on u.id = r.user_id
      where ro.beheer
        and u.blocked_at is null
        and u.deactivated_at is null
        and exists (
          select 1 from better_auth.account a where a."userId" = u.id and a."providerId" = 'credential'
        )
    )
  $$;


ALTER FUNCTION app.has_counted_beheer() OWNER TO app_definer;

--
-- Name: integration_enabled(text); Type: FUNCTION; Schema: app; Owner: app_definer
--

CREATE FUNCTION app.integration_enabled(p_name text) RETURNS boolean
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $_$
  declare
    v_enabled boolean;
  begin
    if app.current_user_id() is null then
      raise exception 'FORBIDDEN' using errcode = '42501';
    end if;
    if p_name is null or pg_catalog.length(p_name) > 63 or p_name !~ '^[a-z][a-z0-9-]*$' then
      raise exception 'ongeldige koppelingsnaam' using errcode = '22023';
    end if;
    select s.enabled into v_enabled from app.integration_switches s where s.name = p_name;
    return coalesce(v_enabled, false);
  end
  $_$;


ALTER FUNCTION app.integration_enabled(p_name text) OWNER TO app_definer;

--
-- Name: is_mfa_admin(); Type: FUNCTION; Schema: app; Owner: app_definer
--

CREATE FUNCTION app.is_mfa_admin() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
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


ALTER FUNCTION app.is_mfa_admin() OWNER TO app_definer;

--
-- Name: kit_export_me(); Type: FUNCTION; Schema: app; Owner: app_definer
--

CREATE FUNCTION app.kit_export_me() RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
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


ALTER FUNCTION app.kit_export_me() OWNER TO app_definer;

--
-- Name: mark_mail_failed(bigint, integer, text, integer, integer); Type: FUNCTION; Schema: app; Owner: app_definer
--

CREATE FUNCTION app.mark_mail_failed(p_id bigint, p_attempt integer, p_error text, p_max_attempts integer, p_backoff_seconds integer) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  begin
    if p_max_attempts is null or p_max_attempts < 1 or p_backoff_seconds is null or p_backoff_seconds < 0 then
      raise exception 'ongeldige parameter' using errcode = '22023';
    end if;
    if p_error is null or p_error not in ('SMTP_ERROR', 'ALREADY_ACTIVE', 'NOT_FOUND', 'INTERNAL_ERROR') then
      raise exception 'onbekende foutcode' using errcode = '23514';
    end if;
    update app.mail_outbox m
      set last_error = p_error,
          failed_at = case when m.attempts >= p_max_attempts or p_error in ('ALREADY_ACTIVE', 'NOT_FOUND')
                           then pg_catalog.now() end,
          recipient = case when m.attempts >= p_max_attempts or p_error in ('ALREADY_ACTIVE', 'NOT_FOUND')
                           then null else m.recipient end,
          send_after = case when m.attempts >= p_max_attempts or p_error in ('ALREADY_ACTIVE', 'NOT_FOUND')
                            then m.send_after
                            else pg_catalog.now() + pg_catalog.make_interval(secs => p_backoff_seconds) end,
          locked_until = null
      where m.id = p_id and m.attempts = p_attempt and m.locked_until > pg_catalog.now()
        and m.sent_at is null and m.failed_at is null;
    return found;
  end
  $$;


ALTER FUNCTION app.mark_mail_failed(p_id bigint, p_attempt integer, p_error text, p_max_attempts integer, p_backoff_seconds integer) OWNER TO app_definer;

--
-- Name: mark_mail_sent(bigint, integer); Type: FUNCTION; Schema: app; Owner: app_definer
--

CREATE FUNCTION app.mark_mail_sent(p_id bigint, p_attempt integer) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  begin
    update app.mail_outbox m
      set sent_at = pg_catalog.now(), recipient = null, locked_until = null
      where m.id = p_id and m.attempts = p_attempt and m.locked_until > pg_catalog.now()
        and m.sent_at is null and m.failed_at is null;
    return found;
  end
  $$;


ALTER FUNCTION app.mark_mail_sent(p_id bigint, p_attempt integer) OWNER TO app_definer;

--
-- Name: purge_expired(regclass, integer); Type: FUNCTION; Schema: app; Owner: app_definer
--

CREATE FUNCTION app.purge_expired(p_table regclass, p_batch integer) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
  declare
    v_time_column text;
    v_keep interval;
    v_purger text;
    v_count integer;
  begin
    select r.time_column, r.keep, r.purger into v_time_column, v_keep, v_purger
      from app.retention r where r.table_name = p_table;
    if not found then
      raise exception 'tabel % staat niet in app.retention', p_table using errcode = '22023';
    end if;
    if v_purger <> 'app' then
      raise exception 'tabel % wordt niet door app.purge_expired opgeruimd', p_table using errcode = '22023';
    end if;
    -- ctid is per partitie uniek, niet over de hele tabel: een gepartitioneerde tabel vraagt een eigen opruimvorm.
    if (select c.relkind from pg_catalog.pg_class c where c.oid = p_table) = 'p' then
      raise exception 'tabel % is gepartitioneerd', p_table using errcode = '22023';
    end if;
    if p_batch is null or p_batch < 1 or p_batch > 1000 then
      raise exception 'batch buiten 1 … 1000' using errcode = '22023';
    end if;
    if v_keep is null then
      return 0;
    end if;
    execute pg_catalog.format(
      'delete from %s where ctid = any (array(select ctid from %s where %I < $1 limit $2))',
      p_table, p_table, v_time_column
    ) using app.retention_cutoff(p_table), p_batch;
    get diagnostics v_count = row_count;
    return v_count;
  end
  $_$;


ALTER FUNCTION app.purge_expired(p_table regclass, p_batch integer) OWNER TO app_definer;

--
-- Name: register_role(text, boolean); Type: FUNCTION; Schema: app; Owner: app_definer
--

CREATE FUNCTION app.register_role(p_name text, p_beheer boolean) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  begin
    if p_name is null or p_beheer is null or p_name in ('user', 'admin') then
      raise exception 'ongeldige rol' using errcode = '22023';
    end if;
    insert into app.roles (name, beheer) values (p_name, p_beheer)
      on conflict (name) do update set beheer = excluded.beheer;
  end
  $$;


ALTER FUNCTION app.register_role(p_name text, p_beheer boolean) OWNER TO app_definer;

--
-- Name: request_id(); Type: FUNCTION; Schema: app; Owner: app_migrator
--

CREATE FUNCTION app.request_id() RETURNS text
    LANGUAGE sql STABLE
    RETURN NULLIF(current_setting('app.request_id'::text, true), ''::text);


ALTER FUNCTION app.request_id() OWNER TO app_migrator;

--
-- Name: retention_cutoff(regclass); Type: FUNCTION; Schema: app; Owner: app_definer
--

CREATE FUNCTION app.retention_cutoff(p_table regclass) RETURNS timestamp with time zone
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  declare
    v_keep interval;
  begin
    select r.keep into v_keep from app.retention r where r.table_name = p_table;
    if not found then
      raise exception 'tabel % staat niet in app.retention', p_table using errcode = '22023';
    end if;
    if v_keep is null then
      return '-infinity'::timestamptz;
    end if;
    return pg_catalog.now() - v_keep;
  end
  $$;


ALTER FUNCTION app.retention_cutoff(p_table regclass) OWNER TO app_definer;

--
-- Name: retention_targets(); Type: FUNCTION; Schema: app; Owner: app_definer
--

CREATE FUNCTION app.retention_targets() RETURNS SETOF regclass
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
    select r.table_name from app.retention r
    where r.purger = 'app' and r.keep is not null
    order by r.table_name::text
  $$;


ALTER FUNCTION app.retention_targets() OWNER TO app_definer;

--
-- Name: roles_keep_one_beheer(); Type: FUNCTION; Schema: app; Owner: app_definer
--

CREATE FUNCTION app.roles_keep_one_beheer() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  begin
    if old.beheer and (tg_op = 'DELETE' or not new.beheer) then
      perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('public.user_roles:last_admin'));
      if exists (
        select 1
        from public.user_roles r
        join better_auth."user" u on u.id = r.user_id
        where r.role = old.name
          and u.blocked_at is null
          and u.deactivated_at is null
          and exists (
            select 1 from better_auth.account a where a."userId" = u.id and a."providerId" = 'credential'
          )
      ) and not app.has_counted_beheer() then
        raise exception 'LAST_ADMIN' using errcode = 'P0001', detail = 'De laatste beheerder kan niet weg.';
      end if;
    end if;
    return null;
  end
  $$;


ALTER FUNCTION app.roles_keep_one_beheer() OWNER TO app_definer;

--
-- Name: session_strength(); Type: FUNCTION; Schema: app; Owner: app_migrator
--

CREATE FUNCTION app.session_strength() RETURNS text
    LANGUAGE sql STABLE
    RETURN COALESCE(NULLIF(current_setting('app.session_strength'::text, true), ''::text), 'none'::text);


ALTER FUNCTION app.session_strength() OWNER TO app_migrator;

--
-- Name: set_account_blocked(text, boolean); Type: FUNCTION; Schema: app; Owner: app_definer
--

CREATE FUNCTION app.set_account_blocked(p_user_id text, p_blocked boolean) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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


ALTER FUNCTION app.set_account_blocked(p_user_id text, p_blocked boolean) OWNER TO app_definer;

--
-- Name: set_account_deactivated(text, boolean); Type: FUNCTION; Schema: app; Owner: app_definer
--

CREATE FUNCTION app.set_account_deactivated(p_user_id text, p_deactivated boolean) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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


ALTER FUNCTION app.set_account_deactivated(p_user_id text, p_deactivated boolean) OWNER TO app_definer;

--
-- Name: set_integration_enabled(text, boolean); Type: FUNCTION; Schema: app; Owner: app_definer
--

CREATE FUNCTION app.set_integration_enabled(p_name text, p_enabled boolean) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
  declare
    v_current boolean;
  begin
    if not app.is_mfa_admin()
       and not (session_user = 'app_migrator' and app.current_user_id() is null) then
      raise exception 'FORBIDDEN' using errcode = '42501';
    end if;
    if p_name is null or pg_catalog.length(p_name) > 63 or p_name !~ '^[a-z][a-z0-9-]*$' then
      raise exception 'ongeldige koppelingsnaam' using errcode = '22023';
    end if;
    if p_enabled is null then
      raise exception 'ongeldige stand' using errcode = '22023';
    end if;
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('app.integration_switches:' || p_name));
    select s.enabled into v_current from app.integration_switches s where s.name = p_name;
    if coalesce(v_current, false) = p_enabled then
      return;
    end if;
    insert into app.integration_switches (name, enabled, updated_at)
      values (p_name, p_enabled, pg_catalog.now())
      on conflict (name) do update
        set enabled = excluded.enabled, updated_at = excluded.updated_at;
    insert into app.audit_log (actor_id, action, target_type, target_id, request_id, details)
      values (
        app.current_user_id(),
        case when p_enabled then 'core.integration.enable' else 'core.integration.disable' end,
        'integration', p_name, app.request_id(), '{}'::jsonb
      );
  end
  $_$;


ALTER FUNCTION app.set_integration_enabled(p_name text, p_enabled boolean) OWNER TO app_definer;

--
-- Name: unregister_role(text); Type: FUNCTION; Schema: app; Owner: app_definer
--

CREATE FUNCTION app.unregister_role(p_name text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  begin
    if p_name is null or p_name in ('user', 'admin') then
      raise exception 'ongeldige rol' using errcode = '22023';
    end if;
    delete from app.roles where name = p_name;
  end
  $$;


ALTER FUNCTION app.unregister_role(p_name text) OWNER TO app_definer;

--
-- Name: user_roles_keep_one_admin(); Type: FUNCTION; Schema: app; Owner: app_definer
--

CREATE FUNCTION app.user_roles_keep_one_admin() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  begin
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('public.user_roles:last_admin'));
    if exists (select 1 from app.roles ro where ro.name = old.role and ro.beheer)
       and (tg_op = 'DELETE' or not exists (select 1 from app.roles ro where ro.name = new.role and ro.beheer))
       and not app.has_counted_beheer() then
      raise exception 'LAST_ADMIN' using errcode = 'P0001', detail = 'De laatste beheerder kan niet weg.';
    end if;
    return null;
  end
  $$;


ALTER FUNCTION app.user_roles_keep_one_admin() OWNER TO app_definer;

SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: mail_outbox; Type: TABLE; Schema: app; Owner: app_migrator
--

CREATE TABLE app.mail_outbox (
    id bigint NOT NULL,
    kind text NOT NULL,
    user_id text NOT NULL,
    recipient text,
    send_after timestamp with time zone DEFAULT now() NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    locked_until timestamp with time zone,
    sent_at timestamp with time zone,
    failed_at timestamp with time zone,
    last_error text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT mail_outbox_attempts_check CHECK ((attempts >= 0)),
    CONSTRAINT mail_outbox_check CHECK (((sent_at IS NULL) OR (failed_at IS NULL))),
    CONSTRAINT mail_outbox_check1 CHECK ((((sent_at IS NULL) AND (failed_at IS NULL)) OR (recipient IS NULL))),
    CONSTRAINT mail_outbox_kind_check CHECK ((kind ~ '^[a-z]+(\.[a-z_]+)+$'::text)),
    CONSTRAINT mail_outbox_last_error_check CHECK ((last_error = ANY (ARRAY['SMTP_ERROR'::text, 'ALREADY_ACTIVE'::text, 'NOT_FOUND'::text, 'INTERNAL_ERROR'::text])))
);

ALTER TABLE ONLY app.mail_outbox FORCE ROW LEVEL SECURITY;


ALTER TABLE app.mail_outbox OWNER TO app_migrator;

--
-- Name: account; Type: TABLE; Schema: better_auth; Owner: app_migrator
--

CREATE TABLE better_auth.account (
    id text NOT NULL,
    "accountId" text NOT NULL,
    "providerId" text NOT NULL,
    "userId" text NOT NULL,
    "accessToken" text,
    "refreshToken" text,
    "idToken" text,
    "accessTokenExpiresAt" timestamp with time zone,
    "refreshTokenExpiresAt" timestamp with time zone,
    scope text,
    password text,
    "createdAt" timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL
);


ALTER TABLE better_auth.account OWNER TO app_migrator;

--
-- Name: user; Type: TABLE; Schema: better_auth; Owner: app_migrator
--

CREATE TABLE better_auth."user" (
    id text NOT NULL,
    name text NOT NULL,
    email text NOT NULL,
    "emailVerified" boolean NOT NULL,
    image text,
    "createdAt" timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "twoFactorEnabled" boolean,
    blocked_at timestamp with time zone,
    last_login_at timestamp with time zone,
    deactivated_at timestamp with time zone,
    session_version integer DEFAULT 0 NOT NULL
);


ALTER TABLE better_auth."user" OWNER TO app_migrator;

--
-- Name: user_roles; Type: TABLE; Schema: public; Owner: app_migrator
--

CREATE TABLE public.user_roles (
    user_id text NOT NULL,
    role text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.user_roles FORCE ROW LEVEL SECURITY;


ALTER TABLE public.user_roles OWNER TO app_migrator;

--
-- Name: accounts; Type: VIEW; Schema: app; Owner: app_definer
--

CREATE VIEW app.accounts WITH (security_barrier='true') AS
 SELECT u.id,
    u.name,
    u.email,
    r.role,
    s.status,
    u."createdAt" AS created_at,
    u.last_login_at,
    u.deactivated_at,
    u.blocked_at,
        CASE
            WHEN (s.status = 'invited'::text) THEN ( SELECT
                    CASE
                        WHEN (m.failed_at IS NOT NULL) THEN 'failed'::text
                        WHEN (m.sent_at IS NOT NULL) THEN 'sent'::text
                        ELSE 'queued'::text
                    END AS "case"
               FROM app.mail_outbox m
              WHERE ((m.user_id = u.id) AND (m.kind = 'core.invitation'::text))
              ORDER BY m.created_at DESC, m.id DESC
             LIMIT 1)
            ELSE NULL::text
        END AS invitation
   FROM ((better_auth."user" u
     JOIN public.user_roles r ON ((r.user_id = u.id)))
     CROSS JOIN LATERAL ( SELECT
                CASE
                    WHEN (u.blocked_at IS NOT NULL) THEN 'blocked'::text
                    WHEN (u.deactivated_at IS NOT NULL) THEN 'deactivated'::text
                    WHEN (EXISTS ( SELECT 1
                       FROM better_auth.account a
                      WHERE ((a."userId" = u.id) AND (a."providerId" = 'credential'::text)))) THEN 'active'::text
                    ELSE 'invited'::text
                END AS status) s)
  WHERE ( SELECT app.is_mfa_admin() AS is_mfa_admin);


ALTER VIEW app.accounts OWNER TO app_definer;

--
-- Name: audit_log; Type: TABLE; Schema: app; Owner: app_migrator
--

CREATE TABLE app.audit_log (
    id bigint NOT NULL,
    at timestamp with time zone DEFAULT now() NOT NULL,
    actor_id text,
    db_role text DEFAULT SESSION_USER NOT NULL,
    action text NOT NULL,
    target_type text,
    target_id text,
    request_id text,
    details jsonb DEFAULT '{}'::jsonb NOT NULL,
    CONSTRAINT audit_log_action_check CHECK ((action ~ '^[a-z]+(\.[a-z_]+)+$'::text)),
    CONSTRAINT audit_log_details_check CHECK (((jsonb_typeof(details) = 'object'::text) AND (octet_length((details)::text) <= 2048))),
    CONSTRAINT audit_log_target_id_check CHECK ((target_id ~ '^[A-Za-z0-9_.:-]{1,128}$'::text)),
    CONSTRAINT audit_log_target_type_check CHECK ((target_type ~ '^[a-z_]+$'::text))
);

ALTER TABLE ONLY app.audit_log FORCE ROW LEVEL SECURITY;


ALTER TABLE app.audit_log OWNER TO app_migrator;

--
-- Name: audit_log_id_seq; Type: SEQUENCE; Schema: app; Owner: app_migrator
--

ALTER TABLE app.audit_log ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME app.audit_log_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: file_deletions; Type: TABLE; Schema: app; Owner: app_migrator
--

CREATE TABLE app.file_deletions (
    storage_key text NOT NULL,
    queued_at timestamp with time zone DEFAULT now() NOT NULL,
    claimed_until timestamp with time zone,
    attempts integer DEFAULT 0 NOT NULL
);

ALTER TABLE ONLY app.file_deletions FORCE ROW LEVEL SECURITY;


ALTER TABLE app.file_deletions OWNER TO app_migrator;

--
-- Name: integration_switches; Type: TABLE; Schema: app; Owner: app_migrator
--

CREATE TABLE app.integration_switches (
    name text NOT NULL,
    enabled boolean NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT integration_switches_name_check CHECK (((name ~ '^[a-z][a-z0-9-]*$'::text) AND (length(name) <= 63)))
);

ALTER TABLE ONLY app.integration_switches FORCE ROW LEVEL SECURITY;


ALTER TABLE app.integration_switches OWNER TO app_migrator;

--
-- Name: mail_outbox_id_seq; Type: SEQUENCE; Schema: app; Owner: app_migrator
--

ALTER TABLE app.mail_outbox ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME app.mail_outbox_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: one_time_use; Type: TABLE; Schema: app; Owner: app_migrator
--

CREATE TABLE app.one_time_use (
    key text NOT NULL,
    expires_at timestamp with time zone NOT NULL
);

ALTER TABLE ONLY app.one_time_use FORCE ROW LEVEL SECURITY;


ALTER TABLE app.one_time_use OWNER TO app_migrator;

--
-- Name: rate_limits; Type: TABLE; Schema: app; Owner: app_migrator
--

CREATE UNLOGGED TABLE app.rate_limits (
    key text NOT NULL,
    window_start timestamp with time zone NOT NULL,
    hits integer NOT NULL,
    CONSTRAINT rate_limits_hits_check CHECK ((hits > 0))
);

ALTER TABLE ONLY app.rate_limits FORCE ROW LEVEL SECURITY;


ALTER TABLE app.rate_limits OWNER TO app_migrator;

--
-- Name: retention; Type: TABLE; Schema: app; Owner: app_migrator
--

CREATE TABLE app.retention (
    table_name regclass NOT NULL,
    time_column text,
    keep interval,
    purger text NOT NULL,
    reason text NOT NULL,
    CONSTRAINT retention_check CHECK (((keep IS NULL) OR (time_column IS NOT NULL))),
    CONSTRAINT retention_keep_check CHECK ((keep >= '00:00:00'::interval)),
    CONSTRAINT retention_purger_check CHECK ((purger = ANY (ARRAY['app'::text, 'auth'::text]))),
    CONSTRAINT retention_reason_check CHECK ((length(btrim(reason)) > 0))
);

ALTER TABLE ONLY app.retention FORCE ROW LEVEL SECURITY;


ALTER TABLE app.retention OWNER TO app_migrator;

--
-- Name: roles; Type: TABLE; Schema: app; Owner: app_migrator
--

CREATE TABLE app.roles (
    name text NOT NULL,
    beheer boolean NOT NULL,
    CONSTRAINT roles_check CHECK ((((name <> 'admin'::text) OR beheer) AND ((name <> 'user'::text) OR (NOT beheer)))),
    CONSTRAINT roles_name_check CHECK (((name ~ '^[a-z][a-z0-9_]*$'::text) AND (length(name) <= 32)))
);

ALTER TABLE ONLY app.roles FORCE ROW LEVEL SECURITY;


ALTER TABLE app.roles OWNER TO app_migrator;

--
-- Name: rateLimit; Type: TABLE; Schema: better_auth; Owner: app_migrator
--

CREATE TABLE better_auth."rateLimit" (
    id text NOT NULL,
    key text NOT NULL,
    count integer NOT NULL,
    "lastRequest" bigint NOT NULL
);


ALTER TABLE better_auth."rateLimit" OWNER TO app_migrator;

--
-- Name: session; Type: TABLE; Schema: better_auth; Owner: app_migrator
--

CREATE TABLE better_auth.session (
    id text NOT NULL,
    "expiresAt" timestamp with time zone NOT NULL,
    token text NOT NULL,
    "createdAt" timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    "ipAddress" text,
    "userAgent" text,
    "userId" text NOT NULL,
    session_strength text DEFAULT 'password'::text NOT NULL,
    session_version integer DEFAULT 0 NOT NULL,
    kit_stay_signed_in boolean DEFAULT false NOT NULL,
    CONSTRAINT session_strength_check CHECK ((session_strength = ANY (ARRAY['password'::text, 'mfa'::text])))
);


ALTER TABLE better_auth.session OWNER TO app_migrator;

--
-- Name: twoFactor; Type: TABLE; Schema: better_auth; Owner: app_migrator
--

CREATE TABLE better_auth."twoFactor" (
    id text NOT NULL,
    secret text NOT NULL,
    "backupCodes" text NOT NULL,
    "userId" text NOT NULL,
    verified boolean,
    "failedVerificationCount" integer,
    "lockedUntil" timestamp with time zone
);


ALTER TABLE better_auth."twoFactor" OWNER TO app_migrator;

--
-- Name: verification; Type: TABLE; Schema: better_auth; Owner: app_migrator
--

CREATE TABLE better_auth.verification (
    id text NOT NULL,
    identifier text NOT NULL,
    value text NOT NULL,
    "expiresAt" timestamp with time zone NOT NULL,
    "createdAt" timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


ALTER TABLE better_auth.verification OWNER TO app_migrator;

--
-- Name: files; Type: TABLE; Schema: public; Owner: app_migrator
--

CREATE TABLE public.files (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    owner_id text DEFAULT app.current_user_id() NOT NULL,
    storage_key text GENERATED ALWAYS AS (('files/'::text || (id)::text)) STORED,
    filename text NOT NULL,
    content_type text NOT NULL,
    size_bytes bigint NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    upload_expires_at timestamp with time zone,
    completed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT files_content_type_length CHECK (((char_length(content_type) >= 1) AND (char_length(content_type) <= 255))),
    CONSTRAINT files_filename_length CHECK (((char_length(filename) >= 1) AND (char_length(filename) <= 255))),
    CONSTRAINT files_filename_no_control CHECK ((filename !~ '[\u0001-\u001f\u007f-\u009f]'::text)),
    CONSTRAINT files_size_bytes_range CHECK (((size_bytes > 0) AND (size_bytes <= 26214400))),
    CONSTRAINT files_status_known CHECK ((status = ANY (ARRAY['pending'::text, 'ready'::text]))),
    CONSTRAINT files_status_times CHECK ((((status = 'pending'::text) AND (upload_expires_at IS NOT NULL) AND (completed_at IS NULL)) OR ((status = 'ready'::text) AND (upload_expires_at IS NULL) AND (completed_at IS NOT NULL))))
);

ALTER TABLE ONLY public.files FORCE ROW LEVEL SECURITY;


ALTER TABLE public.files OWNER TO app_migrator;

--
-- Name: schema_migrations; Type: TABLE; Schema: public; Owner: app_migrator
--

CREATE TABLE public.schema_migrations (
    version character varying NOT NULL
);


ALTER TABLE public.schema_migrations OWNER TO app_migrator;

--
-- Name: audit_log audit_log_pkey; Type: CONSTRAINT; Schema: app; Owner: app_migrator
--

ALTER TABLE ONLY app.audit_log
    ADD CONSTRAINT audit_log_pkey PRIMARY KEY (id);


--
-- Name: file_deletions file_deletions_pkey; Type: CONSTRAINT; Schema: app; Owner: app_migrator
--

ALTER TABLE ONLY app.file_deletions
    ADD CONSTRAINT file_deletions_pkey PRIMARY KEY (storage_key);


--
-- Name: integration_switches integration_switches_pkey; Type: CONSTRAINT; Schema: app; Owner: app_migrator
--

ALTER TABLE ONLY app.integration_switches
    ADD CONSTRAINT integration_switches_pkey PRIMARY KEY (name);


--
-- Name: mail_outbox mail_outbox_pkey; Type: CONSTRAINT; Schema: app; Owner: app_migrator
--

ALTER TABLE ONLY app.mail_outbox
    ADD CONSTRAINT mail_outbox_pkey PRIMARY KEY (id);


--
-- Name: one_time_use one_time_use_pkey; Type: CONSTRAINT; Schema: app; Owner: app_migrator
--

ALTER TABLE ONLY app.one_time_use
    ADD CONSTRAINT one_time_use_pkey PRIMARY KEY (key);


--
-- Name: rate_limits rate_limits_pkey; Type: CONSTRAINT; Schema: app; Owner: app_migrator
--

ALTER TABLE ONLY app.rate_limits
    ADD CONSTRAINT rate_limits_pkey PRIMARY KEY (key);


--
-- Name: retention retention_pkey; Type: CONSTRAINT; Schema: app; Owner: app_migrator
--

ALTER TABLE ONLY app.retention
    ADD CONSTRAINT retention_pkey PRIMARY KEY (table_name);


--
-- Name: roles roles_pkey; Type: CONSTRAINT; Schema: app; Owner: app_migrator
--

ALTER TABLE ONLY app.roles
    ADD CONSTRAINT roles_pkey PRIMARY KEY (name);


--
-- Name: account account_pkey; Type: CONSTRAINT; Schema: better_auth; Owner: app_migrator
--

ALTER TABLE ONLY better_auth.account
    ADD CONSTRAINT account_pkey PRIMARY KEY (id);


--
-- Name: rateLimit rateLimit_key_key; Type: CONSTRAINT; Schema: better_auth; Owner: app_migrator
--

ALTER TABLE ONLY better_auth."rateLimit"
    ADD CONSTRAINT "rateLimit_key_key" UNIQUE (key);


--
-- Name: rateLimit rateLimit_pkey; Type: CONSTRAINT; Schema: better_auth; Owner: app_migrator
--

ALTER TABLE ONLY better_auth."rateLimit"
    ADD CONSTRAINT "rateLimit_pkey" PRIMARY KEY (id);


--
-- Name: session session_pkey; Type: CONSTRAINT; Schema: better_auth; Owner: app_migrator
--

ALTER TABLE ONLY better_auth.session
    ADD CONSTRAINT session_pkey PRIMARY KEY (id);


--
-- Name: session session_token_key; Type: CONSTRAINT; Schema: better_auth; Owner: app_migrator
--

ALTER TABLE ONLY better_auth.session
    ADD CONSTRAINT session_token_key UNIQUE (token);


--
-- Name: twoFactor twoFactor_pkey; Type: CONSTRAINT; Schema: better_auth; Owner: app_migrator
--

ALTER TABLE ONLY better_auth."twoFactor"
    ADD CONSTRAINT "twoFactor_pkey" PRIMARY KEY (id);


--
-- Name: user user_email_key; Type: CONSTRAINT; Schema: better_auth; Owner: app_migrator
--

ALTER TABLE ONLY better_auth."user"
    ADD CONSTRAINT user_email_key UNIQUE (email);


--
-- Name: user user_pkey; Type: CONSTRAINT; Schema: better_auth; Owner: app_migrator
--

ALTER TABLE ONLY better_auth."user"
    ADD CONSTRAINT user_pkey PRIMARY KEY (id);


--
-- Name: verification verification_pkey; Type: CONSTRAINT; Schema: better_auth; Owner: app_migrator
--

ALTER TABLE ONLY better_auth.verification
    ADD CONSTRAINT verification_pkey PRIMARY KEY (id);


--
-- Name: files files_pkey; Type: CONSTRAINT; Schema: public; Owner: app_migrator
--

ALTER TABLE ONLY public.files
    ADD CONSTRAINT files_pkey PRIMARY KEY (id);


--
-- Name: files files_storage_key_key; Type: CONSTRAINT; Schema: public; Owner: app_migrator
--

ALTER TABLE ONLY public.files
    ADD CONSTRAINT files_storage_key_key UNIQUE (storage_key);


--
-- Name: schema_migrations schema_migrations_pkey; Type: CONSTRAINT; Schema: public; Owner: app_migrator
--

ALTER TABLE ONLY public.schema_migrations
    ADD CONSTRAINT schema_migrations_pkey PRIMARY KEY (version);


--
-- Name: user_roles user_roles_pkey; Type: CONSTRAINT; Schema: public; Owner: app_migrator
--

ALTER TABLE ONLY public.user_roles
    ADD CONSTRAINT user_roles_pkey PRIMARY KEY (user_id);


--
-- Name: audit_log_actor_idx; Type: INDEX; Schema: app; Owner: app_migrator
--

CREATE INDEX audit_log_actor_idx ON app.audit_log USING btree (actor_id, at);


--
-- Name: audit_log_target_idx; Type: INDEX; Schema: app; Owner: app_migrator
--

CREATE INDEX audit_log_target_idx ON app.audit_log USING btree (target_type, target_id, at);


--
-- Name: mail_outbox_claim_idx; Type: INDEX; Schema: app; Owner: app_migrator
--

CREATE INDEX mail_outbox_claim_idx ON app.mail_outbox USING btree (send_after, id) WHERE ((sent_at IS NULL) AND (failed_at IS NULL));


--
-- Name: mail_outbox_user_kind_idx; Type: INDEX; Schema: app; Owner: app_migrator
--

CREATE INDEX mail_outbox_user_kind_idx ON app.mail_outbox USING btree (user_id, kind, created_at);


--
-- Name: account_userId_idx; Type: INDEX; Schema: better_auth; Owner: app_migrator
--

CREATE INDEX "account_userId_idx" ON better_auth.account USING btree ("userId");


--
-- Name: session_userId_idx; Type: INDEX; Schema: better_auth; Owner: app_migrator
--

CREATE INDEX "session_userId_idx" ON better_auth.session USING btree ("userId");


--
-- Name: twoFactor_secret_idx; Type: INDEX; Schema: better_auth; Owner: app_migrator
--

CREATE INDEX "twoFactor_secret_idx" ON better_auth."twoFactor" USING btree (secret);


--
-- Name: twoFactor_userId_idx; Type: INDEX; Schema: better_auth; Owner: app_migrator
--

CREATE INDEX "twoFactor_userId_idx" ON better_auth."twoFactor" USING btree ("userId");


--
-- Name: verification_identifier_idx; Type: INDEX; Schema: better_auth; Owner: app_migrator
--

CREATE INDEX verification_identifier_idx ON better_auth.verification USING btree (identifier);


--
-- Name: files_owner_created_idx; Type: INDEX; Schema: public; Owner: app_migrator
--

CREATE INDEX files_owner_created_idx ON public.files USING btree (owner_id, created_at DESC, id DESC);


--
-- Name: audit_log audit_log_delete_expired_only; Type: TRIGGER; Schema: app; Owner: app_migrator
--

CREATE TRIGGER audit_log_delete_expired_only BEFORE DELETE ON app.audit_log FOR EACH ROW EXECUTE FUNCTION app.audit_log_guard_delete();


--
-- Name: audit_log audit_log_no_truncate; Type: TRIGGER; Schema: app; Owner: app_migrator
--

CREATE TRIGGER audit_log_no_truncate BEFORE TRUNCATE ON app.audit_log FOR EACH STATEMENT EXECUTE FUNCTION app.audit_log_guard();


--
-- Name: audit_log audit_log_no_update; Type: TRIGGER; Schema: app; Owner: app_migrator
--

CREATE TRIGGER audit_log_no_update BEFORE UPDATE ON app.audit_log FOR EACH STATEMENT EXECUTE FUNCTION app.audit_log_guard();


--
-- Name: roles roles_keep_one_beheer; Type: TRIGGER; Schema: app; Owner: app_migrator
--

CREATE TRIGGER roles_keep_one_beheer AFTER DELETE OR UPDATE ON app.roles FOR EACH ROW EXECUTE FUNCTION app.roles_keep_one_beheer();


--
-- Name: files files_enqueue_deletion; Type: TRIGGER; Schema: public; Owner: app_migrator
--

CREATE TRIGGER files_enqueue_deletion AFTER DELETE ON public.files FOR EACH ROW EXECUTE FUNCTION app.enqueue_file_deletion();


--
-- Name: user_roles user_roles_keep_one_admin; Type: TRIGGER; Schema: public; Owner: app_migrator
--

CREATE TRIGGER user_roles_keep_one_admin AFTER DELETE OR UPDATE ON public.user_roles FOR EACH ROW EXECUTE FUNCTION app.user_roles_keep_one_admin();


--
-- Name: mail_outbox mail_outbox_user_id_fkey; Type: FK CONSTRAINT; Schema: app; Owner: app_migrator
--

ALTER TABLE ONLY app.mail_outbox
    ADD CONSTRAINT mail_outbox_user_id_fkey FOREIGN KEY (user_id) REFERENCES better_auth."user"(id) ON DELETE CASCADE;


--
-- Name: account account_userId_fkey; Type: FK CONSTRAINT; Schema: better_auth; Owner: app_migrator
--

ALTER TABLE ONLY better_auth.account
    ADD CONSTRAINT "account_userId_fkey" FOREIGN KEY ("userId") REFERENCES better_auth."user"(id) ON DELETE CASCADE;


--
-- Name: session session_userId_fkey; Type: FK CONSTRAINT; Schema: better_auth; Owner: app_migrator
--

ALTER TABLE ONLY better_auth.session
    ADD CONSTRAINT "session_userId_fkey" FOREIGN KEY ("userId") REFERENCES better_auth."user"(id) ON DELETE CASCADE;


--
-- Name: twoFactor twoFactor_userId_fkey; Type: FK CONSTRAINT; Schema: better_auth; Owner: app_migrator
--

ALTER TABLE ONLY better_auth."twoFactor"
    ADD CONSTRAINT "twoFactor_userId_fkey" FOREIGN KEY ("userId") REFERENCES better_auth."user"(id) ON DELETE CASCADE;


--
-- Name: files files_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: app_migrator
--

ALTER TABLE ONLY public.files
    ADD CONSTRAINT files_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES better_auth."user"(id) ON DELETE CASCADE;


--
-- Name: user_roles user_roles_role_fkey; Type: FK CONSTRAINT; Schema: public; Owner: app_migrator
--

ALTER TABLE ONLY public.user_roles
    ADD CONSTRAINT user_roles_role_fkey FOREIGN KEY (role) REFERENCES app.roles(name) ON DELETE RESTRICT;


--
-- Name: user_roles user_roles_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: app_migrator
--

ALTER TABLE ONLY public.user_roles
    ADD CONSTRAINT user_roles_user_id_fkey FOREIGN KEY (user_id) REFERENCES better_auth."user"(id) ON DELETE CASCADE;


--
-- Name: audit_log; Type: ROW SECURITY; Schema: app; Owner: app_migrator
--

ALTER TABLE app.audit_log ENABLE ROW LEVEL SECURITY;

--
-- Name: audit_log audit_log_definer_delete; Type: POLICY; Schema: app; Owner: app_migrator
--

CREATE POLICY audit_log_definer_delete ON app.audit_log FOR DELETE TO app_definer USING ((at < ( SELECT app.retention_cutoff('app.audit_log'::regclass) AS retention_cutoff)));


--
-- Name: audit_log audit_log_definer_insert; Type: POLICY; Schema: app; Owner: app_migrator
--

CREATE POLICY audit_log_definer_insert ON app.audit_log FOR INSERT TO app_definer WITH CHECK (true);


--
-- Name: audit_log audit_log_definer_select; Type: POLICY; Schema: app; Owner: app_migrator
--

CREATE POLICY audit_log_definer_select ON app.audit_log FOR SELECT TO app_definer USING (true);


--
-- Name: audit_log audit_log_select_admin; Type: POLICY; Schema: app; Owner: app_migrator
--

CREATE POLICY audit_log_select_admin ON app.audit_log FOR SELECT TO app_authenticated USING (( SELECT app.is_mfa_admin() AS is_mfa_admin));


--
-- Name: file_deletions; Type: ROW SECURITY; Schema: app; Owner: app_migrator
--

ALTER TABLE app.file_deletions ENABLE ROW LEVEL SECURITY;

--
-- Name: file_deletions file_deletions_definer_all; Type: POLICY; Schema: app; Owner: app_migrator
--

CREATE POLICY file_deletions_definer_all ON app.file_deletions TO app_definer USING (true) WITH CHECK (true);


--
-- Name: integration_switches; Type: ROW SECURITY; Schema: app; Owner: app_migrator
--

ALTER TABLE app.integration_switches ENABLE ROW LEVEL SECURITY;

--
-- Name: integration_switches integration_switches_definer_insert; Type: POLICY; Schema: app; Owner: app_migrator
--

CREATE POLICY integration_switches_definer_insert ON app.integration_switches FOR INSERT TO app_definer WITH CHECK (true);


--
-- Name: integration_switches integration_switches_definer_select; Type: POLICY; Schema: app; Owner: app_migrator
--

CREATE POLICY integration_switches_definer_select ON app.integration_switches FOR SELECT TO app_definer USING (true);


--
-- Name: integration_switches integration_switches_definer_update; Type: POLICY; Schema: app; Owner: app_migrator
--

CREATE POLICY integration_switches_definer_update ON app.integration_switches FOR UPDATE TO app_definer USING (true) WITH CHECK (true);


--
-- Name: mail_outbox; Type: ROW SECURITY; Schema: app; Owner: app_migrator
--

ALTER TABLE app.mail_outbox ENABLE ROW LEVEL SECURITY;

--
-- Name: mail_outbox mail_outbox_definer_delete; Type: POLICY; Schema: app; Owner: app_migrator
--

CREATE POLICY mail_outbox_definer_delete ON app.mail_outbox FOR DELETE TO app_definer USING ((created_at < ( SELECT app.retention_cutoff('app.mail_outbox'::regclass) AS retention_cutoff)));


--
-- Name: mail_outbox mail_outbox_definer_insert; Type: POLICY; Schema: app; Owner: app_migrator
--

CREATE POLICY mail_outbox_definer_insert ON app.mail_outbox FOR INSERT TO app_definer WITH CHECK (true);


--
-- Name: mail_outbox mail_outbox_definer_select; Type: POLICY; Schema: app; Owner: app_migrator
--

CREATE POLICY mail_outbox_definer_select ON app.mail_outbox FOR SELECT TO app_definer USING (true);


--
-- Name: mail_outbox mail_outbox_definer_update; Type: POLICY; Schema: app; Owner: app_migrator
--

CREATE POLICY mail_outbox_definer_update ON app.mail_outbox FOR UPDATE TO app_definer USING (true) WITH CHECK (true);


--
-- Name: one_time_use; Type: ROW SECURITY; Schema: app; Owner: app_migrator
--

ALTER TABLE app.one_time_use ENABLE ROW LEVEL SECURITY;

--
-- Name: one_time_use one_time_use_definer_all; Type: POLICY; Schema: app; Owner: app_migrator
--

CREATE POLICY one_time_use_definer_all ON app.one_time_use TO app_definer USING (true) WITH CHECK (true);


--
-- Name: one_time_use one_time_use_definer_delete_expired; Type: POLICY; Schema: app; Owner: app_migrator
--

CREATE POLICY one_time_use_definer_delete_expired ON app.one_time_use AS RESTRICTIVE FOR DELETE TO app_definer USING ((expires_at < ( SELECT app.retention_cutoff('app.one_time_use'::regclass) AS retention_cutoff)));


--
-- Name: rate_limits; Type: ROW SECURITY; Schema: app; Owner: app_migrator
--

ALTER TABLE app.rate_limits ENABLE ROW LEVEL SECURITY;

--
-- Name: rate_limits rate_limits_definer_all; Type: POLICY; Schema: app; Owner: app_migrator
--

CREATE POLICY rate_limits_definer_all ON app.rate_limits TO app_definer USING (true) WITH CHECK (true);


--
-- Name: rate_limits rate_limits_definer_delete_expired; Type: POLICY; Schema: app; Owner: app_migrator
--

CREATE POLICY rate_limits_definer_delete_expired ON app.rate_limits AS RESTRICTIVE FOR DELETE TO app_definer USING ((window_start < ( SELECT app.retention_cutoff('app.rate_limits'::regclass) AS retention_cutoff)));


--
-- Name: retention; Type: ROW SECURITY; Schema: app; Owner: app_migrator
--

ALTER TABLE app.retention ENABLE ROW LEVEL SECURITY;

--
-- Name: retention retention_definer_select; Type: POLICY; Schema: app; Owner: app_migrator
--

CREATE POLICY retention_definer_select ON app.retention FOR SELECT TO app_definer USING (true);


--
-- Name: roles; Type: ROW SECURITY; Schema: app; Owner: app_migrator
--

ALTER TABLE app.roles ENABLE ROW LEVEL SECURITY;

--
-- Name: roles roles_definer_delete; Type: POLICY; Schema: app; Owner: app_migrator
--

CREATE POLICY roles_definer_delete ON app.roles FOR DELETE TO app_definer USING ((name <> ALL (ARRAY['user'::text, 'admin'::text])));


--
-- Name: roles roles_definer_insert; Type: POLICY; Schema: app; Owner: app_migrator
--

CREATE POLICY roles_definer_insert ON app.roles FOR INSERT TO app_definer WITH CHECK (true);


--
-- Name: roles roles_definer_select; Type: POLICY; Schema: app; Owner: app_migrator
--

CREATE POLICY roles_definer_select ON app.roles FOR SELECT TO app_definer USING (true);


--
-- Name: roles roles_definer_update; Type: POLICY; Schema: app; Owner: app_migrator
--

CREATE POLICY roles_definer_update ON app.roles FOR UPDATE TO app_definer USING (true) WITH CHECK (true);


--
-- Name: roles roles_select_authenticated; Type: POLICY; Schema: app; Owner: app_migrator
--

CREATE POLICY roles_select_authenticated ON app.roles FOR SELECT TO app_authenticated USING ((( SELECT app.current_user_id() AS current_user_id) IS NOT NULL));


--
-- Name: files; Type: ROW SECURITY; Schema: public; Owner: app_migrator
--

ALTER TABLE public.files ENABLE ROW LEVEL SECURITY;

--
-- Name: files files_definer_delete_expired; Type: POLICY; Schema: public; Owner: app_migrator
--

CREATE POLICY files_definer_delete_expired ON public.files FOR DELETE TO app_definer USING ((upload_expires_at < ( SELECT app.retention_cutoff('public.files'::regclass) AS retention_cutoff)));


--
-- Name: files files_definer_select; Type: POLICY; Schema: public; Owner: app_migrator
--

CREATE POLICY files_definer_select ON public.files FOR SELECT TO app_definer USING ((upload_expires_at < ( SELECT app.retention_cutoff('public.files'::regclass) AS retention_cutoff)));


--
-- Name: files files_delete_own; Type: POLICY; Schema: public; Owner: app_migrator
--

CREATE POLICY files_delete_own ON public.files FOR DELETE TO app_authenticated USING ((owner_id = ( SELECT app.current_user_id() AS current_user_id)));


--
-- Name: files files_insert_own; Type: POLICY; Schema: public; Owner: app_migrator
--

CREATE POLICY files_insert_own ON public.files FOR INSERT TO app_authenticated WITH CHECK ((owner_id = ( SELECT app.current_user_id() AS current_user_id)));


--
-- Name: files files_select_own; Type: POLICY; Schema: public; Owner: app_migrator
--

CREATE POLICY files_select_own ON public.files FOR SELECT TO app_authenticated USING ((owner_id = ( SELECT app.current_user_id() AS current_user_id)));


--
-- Name: files files_update_own; Type: POLICY; Schema: public; Owner: app_migrator
--

CREATE POLICY files_update_own ON public.files FOR UPDATE TO app_authenticated USING ((owner_id = ( SELECT app.current_user_id() AS current_user_id))) WITH CHECK ((owner_id = ( SELECT app.current_user_id() AS current_user_id)));


--
-- Name: user_roles; Type: ROW SECURITY; Schema: public; Owner: app_migrator
--

ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;

--
-- Name: user_roles user_roles_definer_all; Type: POLICY; Schema: public; Owner: app_migrator
--

CREATE POLICY user_roles_definer_all ON public.user_roles TO app_definer USING (true) WITH CHECK (true);


--
-- Name: user_roles user_roles_select_admin; Type: POLICY; Schema: public; Owner: app_migrator
--

CREATE POLICY user_roles_select_admin ON public.user_roles FOR SELECT TO app_authenticated USING (( SELECT app.is_mfa_admin() AS is_mfa_admin));


--
-- Name: user_roles user_roles_select_own; Type: POLICY; Schema: public; Owner: app_migrator
--

CREATE POLICY user_roles_select_own ON public.user_roles FOR SELECT TO app_authenticated USING ((user_id = ( SELECT app.current_user_id() AS current_user_id)));


--
-- Name: SCHEMA app; Type: ACL; Schema: -; Owner: app_migrator
--

GRANT USAGE ON SCHEMA app TO app_authenticated;
GRANT ALL ON SCHEMA app TO app_definer;
GRANT USAGE ON SCHEMA app TO auth_service;
GRANT USAGE ON SCHEMA app TO app_jobs;


--
-- Name: SCHEMA better_auth; Type: ACL; Schema: -; Owner: app_migrator
--

GRANT USAGE ON SCHEMA better_auth TO auth_service;
GRANT USAGE ON SCHEMA better_auth TO app_definer;


--
-- Name: SCHEMA public; Type: ACL; Schema: -; Owner: pg_database_owner
--

REVOKE USAGE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO app_authenticated;
GRANT USAGE ON SCHEMA public TO app_definer;


--
-- Name: FUNCTION assert_roles_registered(); Type: ACL; Schema: app; Owner: app_definer
--

REVOKE ALL ON FUNCTION app.assert_roles_registered() FROM PUBLIC;


--
-- Name: FUNCTION assign_role(p_user_id text, p_role text); Type: ACL; Schema: app; Owner: app_definer
--

REVOKE ALL ON FUNCTION app.assign_role(p_user_id text, p_role text) FROM PUBLIC;
GRANT ALL ON FUNCTION app.assign_role(p_user_id text, p_role text) TO app_authenticated;
GRANT ALL ON FUNCTION app.assign_role(p_user_id text, p_role text) TO app_migrator;


--
-- Name: FUNCTION audit(p_action text, p_target_type text, p_target_id text, p_details jsonb); Type: ACL; Schema: app; Owner: app_definer
--

REVOKE ALL ON FUNCTION app.audit(p_action text, p_target_type text, p_target_id text, p_details jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION app.audit(p_action text, p_target_type text, p_target_id text, p_details jsonb) TO app_authenticated;


--
-- Name: FUNCTION audit_account_action(p_action text, p_target_id text); Type: ACL; Schema: app; Owner: app_definer
--

REVOKE ALL ON FUNCTION app.audit_account_action(p_action text, p_target_id text) FROM PUBLIC;
GRANT ALL ON FUNCTION app.audit_account_action(p_action text, p_target_id text) TO app_authenticated;


--
-- Name: FUNCTION audit_log_guard(); Type: ACL; Schema: app; Owner: app_definer
--

REVOKE ALL ON FUNCTION app.audit_log_guard() FROM PUBLIC;


--
-- Name: FUNCTION audit_log_guard_delete(); Type: ACL; Schema: app; Owner: app_definer
--

REVOKE ALL ON FUNCTION app.audit_log_guard_delete() FROM PUBLIC;


--
-- Name: FUNCTION audit_second_factor_reset(p_user_id text); Type: ACL; Schema: app; Owner: app_definer
--

REVOKE ALL ON FUNCTION app.audit_second_factor_reset(p_user_id text) FROM PUBLIC;


--
-- Name: FUNCTION claim_file_deletions(p_limit integer, p_min_age_seconds integer); Type: ACL; Schema: app; Owner: app_definer
--

REVOKE ALL ON FUNCTION app.claim_file_deletions(p_limit integer, p_min_age_seconds integer) FROM PUBLIC;
GRANT ALL ON FUNCTION app.claim_file_deletions(p_limit integer, p_min_age_seconds integer) TO app_jobs;


--
-- Name: FUNCTION claim_mail(p_limit integer, p_lease_seconds integer, p_max_attempts integer); Type: ACL; Schema: app; Owner: app_definer
--

REVOKE ALL ON FUNCTION app.claim_mail(p_limit integer, p_lease_seconds integer, p_max_attempts integer) FROM PUBLIC;
GRANT ALL ON FUNCTION app.claim_mail(p_limit integer, p_lease_seconds integer, p_max_attempts integer) TO app_jobs;


--
-- Name: FUNCTION claim_one_time_use(p_key text, p_ttl_seconds integer); Type: ACL; Schema: app; Owner: app_definer
--

REVOKE ALL ON FUNCTION app.claim_one_time_use(p_key text, p_ttl_seconds integer) FROM PUBLIC;
GRANT ALL ON FUNCTION app.claim_one_time_use(p_key text, p_ttl_seconds integer) TO auth_service;


--
-- Name: FUNCTION consume_rate_limit(p_bucket text, p_window_seconds integer, p_max integer); Type: ACL; Schema: app; Owner: app_definer
--

REVOKE ALL ON FUNCTION app.consume_rate_limit(p_bucket text, p_window_seconds integer, p_max integer) FROM PUBLIC;
GRANT ALL ON FUNCTION app.consume_rate_limit(p_bucket text, p_window_seconds integer, p_max integer) TO app_authenticated;


--
-- Name: FUNCTION current_user_id(); Type: ACL; Schema: app; Owner: app_migrator
--

REVOKE ALL ON FUNCTION app.current_user_id() FROM PUBLIC;
GRANT ALL ON FUNCTION app.current_user_id() TO app_authenticated;
GRANT ALL ON FUNCTION app.current_user_id() TO app_definer;


--
-- Name: FUNCTION delete_account(p_user_id text); Type: ACL; Schema: app; Owner: app_definer
--

REVOKE ALL ON FUNCTION app.delete_account(p_user_id text) FROM PUBLIC;
GRANT ALL ON FUNCTION app.delete_account(p_user_id text) TO app_authenticated;


--
-- Name: FUNCTION enqueue_file_deletion(); Type: ACL; Schema: app; Owner: app_definer
--

REVOKE ALL ON FUNCTION app.enqueue_file_deletion() FROM PUBLIC;


--
-- Name: FUNCTION enqueue_mail(p_kind text, p_user_id text); Type: ACL; Schema: app; Owner: app_definer
--

REVOKE ALL ON FUNCTION app.enqueue_mail(p_kind text, p_user_id text) FROM PUBLIC;
GRANT ALL ON FUNCTION app.enqueue_mail(p_kind text, p_user_id text) TO app_authenticated;


--
-- Name: FUNCTION export_me(); Type: ACL; Schema: app; Owner: app_definer
--

REVOKE ALL ON FUNCTION app.export_me() FROM PUBLIC;
GRANT ALL ON FUNCTION app.export_me() TO app_authenticated;


--
-- Name: FUNCTION finish_file_deletion(p_key text); Type: ACL; Schema: app; Owner: app_definer
--

REVOKE ALL ON FUNCTION app.finish_file_deletion(p_key text) FROM PUBLIC;
GRANT ALL ON FUNCTION app.finish_file_deletion(p_key text) TO app_jobs;


--
-- Name: FUNCTION has_counted_beheer(); Type: ACL; Schema: app; Owner: app_definer
--

REVOKE ALL ON FUNCTION app.has_counted_beheer() FROM PUBLIC;


--
-- Name: FUNCTION integration_enabled(p_name text); Type: ACL; Schema: app; Owner: app_definer
--

REVOKE ALL ON FUNCTION app.integration_enabled(p_name text) FROM PUBLIC;
GRANT ALL ON FUNCTION app.integration_enabled(p_name text) TO app_authenticated;


--
-- Name: FUNCTION is_mfa_admin(); Type: ACL; Schema: app; Owner: app_definer
--

REVOKE ALL ON FUNCTION app.is_mfa_admin() FROM PUBLIC;
GRANT ALL ON FUNCTION app.is_mfa_admin() TO app_authenticated;


--
-- Name: FUNCTION kit_export_me(); Type: ACL; Schema: app; Owner: app_definer
--

REVOKE ALL ON FUNCTION app.kit_export_me() FROM PUBLIC;
GRANT ALL ON FUNCTION app.kit_export_me() TO app_authenticated;


--
-- Name: FUNCTION mark_mail_failed(p_id bigint, p_attempt integer, p_error text, p_max_attempts integer, p_backoff_seconds integer); Type: ACL; Schema: app; Owner: app_definer
--

REVOKE ALL ON FUNCTION app.mark_mail_failed(p_id bigint, p_attempt integer, p_error text, p_max_attempts integer, p_backoff_seconds integer) FROM PUBLIC;
GRANT ALL ON FUNCTION app.mark_mail_failed(p_id bigint, p_attempt integer, p_error text, p_max_attempts integer, p_backoff_seconds integer) TO app_jobs;


--
-- Name: FUNCTION mark_mail_sent(p_id bigint, p_attempt integer); Type: ACL; Schema: app; Owner: app_definer
--

REVOKE ALL ON FUNCTION app.mark_mail_sent(p_id bigint, p_attempt integer) FROM PUBLIC;
GRANT ALL ON FUNCTION app.mark_mail_sent(p_id bigint, p_attempt integer) TO app_jobs;


--
-- Name: FUNCTION purge_expired(p_table regclass, p_batch integer); Type: ACL; Schema: app; Owner: app_definer
--

REVOKE ALL ON FUNCTION app.purge_expired(p_table regclass, p_batch integer) FROM PUBLIC;
GRANT ALL ON FUNCTION app.purge_expired(p_table regclass, p_batch integer) TO app_jobs;


--
-- Name: FUNCTION register_role(p_name text, p_beheer boolean); Type: ACL; Schema: app; Owner: app_definer
--

REVOKE ALL ON FUNCTION app.register_role(p_name text, p_beheer boolean) FROM PUBLIC;


--
-- Name: FUNCTION request_id(); Type: ACL; Schema: app; Owner: app_migrator
--

REVOKE ALL ON FUNCTION app.request_id() FROM PUBLIC;
GRANT ALL ON FUNCTION app.request_id() TO app_definer;


--
-- Name: FUNCTION retention_cutoff(p_table regclass); Type: ACL; Schema: app; Owner: app_definer
--

REVOKE ALL ON FUNCTION app.retention_cutoff(p_table regclass) FROM PUBLIC;


--
-- Name: FUNCTION retention_targets(); Type: ACL; Schema: app; Owner: app_definer
--

REVOKE ALL ON FUNCTION app.retention_targets() FROM PUBLIC;
GRANT ALL ON FUNCTION app.retention_targets() TO app_jobs;


--
-- Name: FUNCTION roles_keep_one_beheer(); Type: ACL; Schema: app; Owner: app_definer
--

REVOKE ALL ON FUNCTION app.roles_keep_one_beheer() FROM PUBLIC;


--
-- Name: FUNCTION session_strength(); Type: ACL; Schema: app; Owner: app_migrator
--

REVOKE ALL ON FUNCTION app.session_strength() FROM PUBLIC;
GRANT ALL ON FUNCTION app.session_strength() TO app_authenticated;
GRANT ALL ON FUNCTION app.session_strength() TO app_definer;


--
-- Name: FUNCTION set_account_blocked(p_user_id text, p_blocked boolean); Type: ACL; Schema: app; Owner: app_definer
--

REVOKE ALL ON FUNCTION app.set_account_blocked(p_user_id text, p_blocked boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION app.set_account_blocked(p_user_id text, p_blocked boolean) TO app_authenticated;


--
-- Name: FUNCTION set_account_deactivated(p_user_id text, p_deactivated boolean); Type: ACL; Schema: app; Owner: app_definer
--

REVOKE ALL ON FUNCTION app.set_account_deactivated(p_user_id text, p_deactivated boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION app.set_account_deactivated(p_user_id text, p_deactivated boolean) TO app_authenticated;


--
-- Name: FUNCTION set_integration_enabled(p_name text, p_enabled boolean); Type: ACL; Schema: app; Owner: app_definer
--

REVOKE ALL ON FUNCTION app.set_integration_enabled(p_name text, p_enabled boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION app.set_integration_enabled(p_name text, p_enabled boolean) TO app_authenticated;
GRANT ALL ON FUNCTION app.set_integration_enabled(p_name text, p_enabled boolean) TO app_migrator;


--
-- Name: FUNCTION unregister_role(p_name text); Type: ACL; Schema: app; Owner: app_definer
--

REVOKE ALL ON FUNCTION app.unregister_role(p_name text) FROM PUBLIC;


--
-- Name: FUNCTION user_roles_keep_one_admin(); Type: ACL; Schema: app; Owner: app_definer
--

REVOKE ALL ON FUNCTION app.user_roles_keep_one_admin() FROM PUBLIC;


--
-- Name: TABLE mail_outbox; Type: ACL; Schema: app; Owner: app_migrator
--

GRANT SELECT,DELETE ON TABLE app.mail_outbox TO app_definer;


--
-- Name: COLUMN mail_outbox.kind; Type: ACL; Schema: app; Owner: app_migrator
--

GRANT INSERT(kind) ON TABLE app.mail_outbox TO app_definer;


--
-- Name: COLUMN mail_outbox.user_id; Type: ACL; Schema: app; Owner: app_migrator
--

GRANT INSERT(user_id) ON TABLE app.mail_outbox TO app_definer;


--
-- Name: COLUMN mail_outbox.recipient; Type: ACL; Schema: app; Owner: app_migrator
--

GRANT INSERT(recipient),UPDATE(recipient) ON TABLE app.mail_outbox TO app_definer;


--
-- Name: COLUMN mail_outbox.send_after; Type: ACL; Schema: app; Owner: app_migrator
--

GRANT UPDATE(send_after) ON TABLE app.mail_outbox TO app_definer;


--
-- Name: COLUMN mail_outbox.attempts; Type: ACL; Schema: app; Owner: app_migrator
--

GRANT UPDATE(attempts) ON TABLE app.mail_outbox TO app_definer;


--
-- Name: COLUMN mail_outbox.locked_until; Type: ACL; Schema: app; Owner: app_migrator
--

GRANT UPDATE(locked_until) ON TABLE app.mail_outbox TO app_definer;


--
-- Name: COLUMN mail_outbox.sent_at; Type: ACL; Schema: app; Owner: app_migrator
--

GRANT UPDATE(sent_at) ON TABLE app.mail_outbox TO app_definer;


--
-- Name: COLUMN mail_outbox.failed_at; Type: ACL; Schema: app; Owner: app_migrator
--

GRANT UPDATE(failed_at) ON TABLE app.mail_outbox TO app_definer;


--
-- Name: COLUMN mail_outbox.last_error; Type: ACL; Schema: app; Owner: app_migrator
--

GRANT UPDATE(last_error) ON TABLE app.mail_outbox TO app_definer;


--
-- Name: TABLE account; Type: ACL; Schema: better_auth; Owner: app_migrator
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE better_auth.account TO auth_service;


--
-- Name: COLUMN account."providerId"; Type: ACL; Schema: better_auth; Owner: app_migrator
--

GRANT SELECT("providerId") ON TABLE better_auth.account TO app_definer;


--
-- Name: COLUMN account."userId"; Type: ACL; Schema: better_auth; Owner: app_migrator
--

GRANT SELECT("userId") ON TABLE better_auth.account TO app_definer;


--
-- Name: TABLE "user"; Type: ACL; Schema: better_auth; Owner: app_migrator
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE better_auth."user" TO auth_service;
GRANT DELETE ON TABLE better_auth."user" TO app_definer;


--
-- Name: COLUMN "user".id; Type: ACL; Schema: better_auth; Owner: app_migrator
--

GRANT SELECT(id) ON TABLE better_auth."user" TO app_definer;


--
-- Name: COLUMN "user".name; Type: ACL; Schema: better_auth; Owner: app_migrator
--

GRANT SELECT(name) ON TABLE better_auth."user" TO app_definer;


--
-- Name: COLUMN "user".email; Type: ACL; Schema: better_auth; Owner: app_migrator
--

GRANT SELECT(email) ON TABLE better_auth."user" TO app_definer;


--
-- Name: COLUMN "user"."createdAt"; Type: ACL; Schema: better_auth; Owner: app_migrator
--

GRANT SELECT("createdAt") ON TABLE better_auth."user" TO app_definer;


--
-- Name: COLUMN "user".blocked_at; Type: ACL; Schema: better_auth; Owner: app_migrator
--

GRANT SELECT(blocked_at),UPDATE(blocked_at) ON TABLE better_auth."user" TO app_definer;


--
-- Name: COLUMN "user".last_login_at; Type: ACL; Schema: better_auth; Owner: app_migrator
--

GRANT SELECT(last_login_at) ON TABLE better_auth."user" TO app_definer;


--
-- Name: COLUMN "user".deactivated_at; Type: ACL; Schema: better_auth; Owner: app_migrator
--

GRANT SELECT(deactivated_at),UPDATE(deactivated_at) ON TABLE better_auth."user" TO app_definer;


--
-- Name: COLUMN "user".session_version; Type: ACL; Schema: better_auth; Owner: app_migrator
--

GRANT SELECT(session_version),UPDATE(session_version) ON TABLE better_auth."user" TO app_definer;


--
-- Name: TABLE user_roles; Type: ACL; Schema: public; Owner: app_migrator
--

GRANT SELECT ON TABLE public.user_roles TO app_authenticated;
GRANT SELECT,INSERT,UPDATE ON TABLE public.user_roles TO app_definer;


--
-- Name: TABLE accounts; Type: ACL; Schema: app; Owner: app_definer
--

GRANT SELECT ON TABLE app.accounts TO app_authenticated;


--
-- Name: TABLE audit_log; Type: ACL; Schema: app; Owner: app_migrator
--

GRANT SELECT,DELETE ON TABLE app.audit_log TO app_definer;
GRANT SELECT ON TABLE app.audit_log TO app_authenticated;


--
-- Name: COLUMN audit_log.actor_id; Type: ACL; Schema: app; Owner: app_migrator
--

GRANT INSERT(actor_id) ON TABLE app.audit_log TO app_definer;


--
-- Name: COLUMN audit_log.action; Type: ACL; Schema: app; Owner: app_migrator
--

GRANT INSERT(action) ON TABLE app.audit_log TO app_definer;


--
-- Name: COLUMN audit_log.target_type; Type: ACL; Schema: app; Owner: app_migrator
--

GRANT INSERT(target_type) ON TABLE app.audit_log TO app_definer;


--
-- Name: COLUMN audit_log.target_id; Type: ACL; Schema: app; Owner: app_migrator
--

GRANT INSERT(target_id) ON TABLE app.audit_log TO app_definer;


--
-- Name: COLUMN audit_log.request_id; Type: ACL; Schema: app; Owner: app_migrator
--

GRANT INSERT(request_id) ON TABLE app.audit_log TO app_definer;


--
-- Name: COLUMN audit_log.details; Type: ACL; Schema: app; Owner: app_migrator
--

GRANT INSERT(details) ON TABLE app.audit_log TO app_definer;


--
-- Name: TABLE file_deletions; Type: ACL; Schema: app; Owner: app_migrator
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE app.file_deletions TO app_definer;


--
-- Name: TABLE integration_switches; Type: ACL; Schema: app; Owner: app_migrator
--

GRANT SELECT,INSERT,UPDATE ON TABLE app.integration_switches TO app_definer;


--
-- Name: TABLE one_time_use; Type: ACL; Schema: app; Owner: app_migrator
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE app.one_time_use TO app_definer;


--
-- Name: TABLE rate_limits; Type: ACL; Schema: app; Owner: app_migrator
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE app.rate_limits TO app_definer;


--
-- Name: TABLE retention; Type: ACL; Schema: app; Owner: app_migrator
--

GRANT SELECT ON TABLE app.retention TO app_definer;


--
-- Name: TABLE roles; Type: ACL; Schema: app; Owner: app_migrator
--

GRANT SELECT ON TABLE app.roles TO app_authenticated;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE app.roles TO app_definer;


--
-- Name: TABLE "rateLimit"; Type: ACL; Schema: better_auth; Owner: app_migrator
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE better_auth."rateLimit" TO auth_service;


--
-- Name: TABLE session; Type: ACL; Schema: better_auth; Owner: app_migrator
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE better_auth.session TO auth_service;


--
-- Name: COLUMN session."createdAt"; Type: ACL; Schema: better_auth; Owner: app_migrator
--

GRANT SELECT("createdAt") ON TABLE better_auth.session TO app_definer;


--
-- Name: COLUMN session."userAgent"; Type: ACL; Schema: better_auth; Owner: app_migrator
--

GRANT SELECT("userAgent") ON TABLE better_auth.session TO app_definer;


--
-- Name: COLUMN session."userId"; Type: ACL; Schema: better_auth; Owner: app_migrator
--

GRANT SELECT("userId") ON TABLE better_auth.session TO app_definer;


--
-- Name: TABLE "twoFactor"; Type: ACL; Schema: better_auth; Owner: app_migrator
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE better_auth."twoFactor" TO auth_service;


--
-- Name: TABLE verification; Type: ACL; Schema: better_auth; Owner: app_migrator
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE better_auth.verification TO auth_service;
GRANT DELETE ON TABLE better_auth.verification TO app_definer;


--
-- Name: COLUMN verification.value; Type: ACL; Schema: better_auth; Owner: app_migrator
--

GRANT SELECT(value) ON TABLE better_auth.verification TO app_definer;


--
-- Name: TABLE files; Type: ACL; Schema: public; Owner: app_migrator
--

GRANT SELECT,DELETE ON TABLE public.files TO app_authenticated;
GRANT SELECT,DELETE ON TABLE public.files TO app_definer;


--
-- Name: COLUMN files.filename; Type: ACL; Schema: public; Owner: app_migrator
--

GRANT INSERT(filename) ON TABLE public.files TO app_authenticated;


--
-- Name: COLUMN files.content_type; Type: ACL; Schema: public; Owner: app_migrator
--

GRANT INSERT(content_type) ON TABLE public.files TO app_authenticated;


--
-- Name: COLUMN files.size_bytes; Type: ACL; Schema: public; Owner: app_migrator
--

GRANT INSERT(size_bytes) ON TABLE public.files TO app_authenticated;


--
-- Name: COLUMN files.status; Type: ACL; Schema: public; Owner: app_migrator
--

GRANT UPDATE(status) ON TABLE public.files TO app_authenticated;


--
-- Name: COLUMN files.upload_expires_at; Type: ACL; Schema: public; Owner: app_migrator
--

GRANT INSERT(upload_expires_at),UPDATE(upload_expires_at) ON TABLE public.files TO app_authenticated;


--
-- Name: COLUMN files.completed_at; Type: ACL; Schema: public; Owner: app_migrator
--

GRANT UPDATE(completed_at) ON TABLE public.files TO app_authenticated;


--
-- Name: DEFAULT PRIVILEGES FOR SEQUENCES; Type: DEFAULT ACL; Schema: better_auth; Owner: app_migrator
--

ALTER DEFAULT PRIVILEGES FOR ROLE app_migrator IN SCHEMA better_auth GRANT SELECT,USAGE ON SEQUENCES TO auth_service;


--
-- Name: DEFAULT PRIVILEGES FOR TABLES; Type: DEFAULT ACL; Schema: better_auth; Owner: app_migrator
--

ALTER DEFAULT PRIVILEGES FOR ROLE app_migrator IN SCHEMA better_auth GRANT SELECT,INSERT,DELETE,UPDATE ON TABLES TO auth_service;


--
-- Name: DEFAULT PRIVILEGES FOR TYPES; Type: DEFAULT ACL; Schema: -; Owner: app_migrator
--

ALTER DEFAULT PRIVILEGES FOR ROLE app_migrator REVOKE ALL ON TYPES FROM PUBLIC;


--
-- Name: DEFAULT PRIVILEGES FOR FUNCTIONS; Type: DEFAULT ACL; Schema: -; Owner: app_definer
--

ALTER DEFAULT PRIVILEGES FOR ROLE app_definer REVOKE ALL ON FUNCTIONS FROM PUBLIC;


--
-- Name: DEFAULT PRIVILEGES FOR FUNCTIONS; Type: DEFAULT ACL; Schema: -; Owner: app_migrator
--

ALTER DEFAULT PRIVILEGES FOR ROLE app_migrator REVOKE ALL ON FUNCTIONS FROM PUBLIC;


--
-- PostgreSQL database dump complete
--


