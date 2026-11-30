-- migrate:up
-- Mail-outbox zonder token (spec mail-outbox, deel A; ADR 0050 punt 4, ADR 0051 punt 14): app.mail_outbox met vier policies
-- to app_definer (vorm van app.audit_log), de rij in app.retention, app.enqueue_mail (klasse client), app.claim_mail,
-- app.mark_mail_sent en app.mark_mail_failed (klasse job) en de kolom invitation in app.accounts. Draait als app_migrator.

create table app.mail_outbox (
  id bigint generated always as identity primary key,
  kind text not null check (kind ~ '^[a-z]+(\.[a-z_]+)+$'),
  user_id text not null references better_auth."user" (id) on delete cascade,
  -- Alleen voor app-mails naar een adres dat geen account is; core-mails laten het leeg (spec, ADR 0050 punt 4).
  recipient text,
  send_after timestamptz not null default pg_catalog.now(),
  attempts integer not null default 0 check (attempts >= 0),
  locked_until timestamptz,
  sent_at timestamptz,
  failed_at timestamptz,
  -- Vaste foutcodes, nooit tekst van de SMTP-server (OV-11). Dezelfde lijst staat in app.mark_mail_failed.
  last_error text check (last_error in ('SMTP_ERROR', 'ALREADY_ACTIVE', 'NOT_FOUND', 'INTERNAL_ERROR')),
  created_at timestamptz not null default pg_catalog.now(),
  check (sent_at is null or failed_at is null),
  -- Het adres gaat weg na verzenden of definitief mislukken.
  check ((sent_at is null and failed_at is null) or recipient is null)
);
alter table app.mail_outbox enable row level security;
alter table app.mail_outbox force row level security;

-- Claimen (wachtende rijen op volgorde), en status, dubbelcontrole en export per gebruiker en soort. Bewust geen unieke
-- partiële index (besluit OV-6): app.enqueue_mail beslist over dubbel.
create index mail_outbox_claim_idx on app.mail_outbox (send_after, id) where sent_at is null and failed_at is null;
create index mail_outbox_user_kind_idx on app.mail_outbox (user_id, kind, created_at);

-- Alleen deze grants: niets aan app_authenticated, api_user, auth_service, app_jobs of PUBLIC.
grant select, delete on app.mail_outbox to app_definer;
grant insert (kind, user_id, recipient) on app.mail_outbox to app_definer;
grant update (attempts, locked_until, send_after, sent_at, failed_at, last_error, recipient) on app.mail_outbox to app_definer;

create policy mail_outbox_definer_select on app.mail_outbox
  for select to app_definer using (true);
create policy mail_outbox_definer_insert on app.mail_outbox
  for insert to app_definer with check (true);
create policy mail_outbox_definer_update on app.mail_outbox
  for update to app_definer using (true) with check (true);
create policy mail_outbox_definer_delete on app.mail_outbox
  for delete to app_definer using (created_at < (select app.retention_cutoff('app.mail_outbox')));

-- Bewaarcatalogus (R-DB-17): FORCE tijdelijk uit, alleen deze rij erin, FORCE weer aan. core.purge ruimt op via
-- app.retention_targets() en app.purge_expired; geen eigen opruimcode.
alter table app.retention no force row level security;
insert into app.retention values
  ('app.mail_outbox', 'created_at', interval '30 days', 'app', 'mail-outbox (ADR 0051 punt 14)');
alter table app.retention force row level security;

-- Zet een core-mail in de rij, in de transactie van de aanroeper (withUser). 1835100524 = 0x6d61696c ('mail' als ASCII): een
-- eigen namespace voor de vorm met twee sleutels, los van JOB_LOCK_NAMESPACE en van de één-sleutel-locks op hashtext(…).
-- De 5 in stap 5 is gelijk aan MAIL_MAX_ATTEMPTS in src/core/shared/limits.ts (gelijkheidstest in
-- test/jobs/mail-claim.int.test.ts); een andere waarde vraagt een migratie die deze functie vervangt.
create function app.enqueue_mail(p_kind text, p_user_id text) returns void
  language plpgsql volatile security definer set search_path = ''
  as $$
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

alter function app.enqueue_mail(text, text) owner to app_definer;
revoke all on function app.enqueue_mail(text, text) from public;
grant execute on function app.enqueue_mail(text, text) to app_authenticated;

-- Claimt hooguit p_limit wachtende rijen met een lease van p_lease_seconds en verhoogt attempts; geeft de verhoogde attempts
-- terug (de claim-identiteit). Eerst gaat elke rij op of boven p_max_attempts zonder geldige lease, ook een in backoff, op
-- failed met INTERNAL_ERROR: de laatste poging had geen uitkomst.
create function app.claim_mail(p_limit integer, p_lease_seconds integer, p_max_attempts integer)
  returns table (id bigint, kind text, user_id text, recipient text, attempts integer)
  language plpgsql volatile security definer set search_path = ''
  as $$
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

alter function app.claim_mail(integer, integer, integer) owner to app_definer;
revoke all on function app.claim_mail(integer, integer, integer) from public;
grant execute on function app.claim_mail(integer, integer, integer) to app_jobs;

-- Markeert een eigen, geldige claim (id, attempts) als verzonden; anders niets en false (OV-12).
create function app.mark_mail_sent(p_id bigint, p_attempt integer) returns boolean
  language plpgsql volatile security definer set search_path = ''
  as $$
  begin
    update app.mail_outbox m
      set sent_at = pg_catalog.now(), recipient = null, locked_until = null
      where m.id = p_id and m.attempts = p_attempt and m.locked_until > pg_catalog.now()
        and m.sent_at is null and m.failed_at is null;
    return found;
  end
  $$;

alter function app.mark_mail_sent(bigint, integer) owner to app_definer;
revoke all on function app.mark_mail_sent(bigint, integer) from public;
grant execute on function app.mark_mail_sent(bigint, integer) to app_jobs;

-- Markeert een eigen, geldige claim als mislukt: definitief (failed_at) op de grens of bij ALREADY_ACTIVE/NOT_FOUND, anders
-- backoff. Eerst de parameters (22023, en 23514 voor een p_error buiten de lijst van de CHECK op last_error), dan de claim.
create function app.mark_mail_failed(
  p_id bigint, p_attempt integer, p_error text, p_max_attempts integer, p_backoff_seconds integer
) returns boolean
  language plpgsql volatile security definer set search_path = ''
  as $$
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

alter function app.mark_mail_failed(bigint, integer, text, integer, integer) owner to app_definer;
revoke all on function app.mark_mail_failed(bigint, integer, text, integer, integer) from public;
grant execute on function app.mark_mail_failed(bigint, integer, text, integer, integer) to app_jobs;

-- app.accounts: zoals in 20261021120000_account_lifecycle.sql (status blocked, deactivated, active, invited), plus de laatste
-- kolom invitation van de nieuwste core.invitation-rij (op created_at, id); null zonder rij of als status <> 'invited' (OV-9).
-- De status staat één keer, in een lateral, zodat invitation dezelfde uitkomst leest.
create or replace view app.accounts with (security_barrier) as
  select u.id,
         u.name,
         u.email,
         r.role,
         s.status,
         u."createdAt" as created_at,
         u.last_login_at,
         u.deactivated_at,
         u.blocked_at,
         case when s.status = 'invited' then (
           select case
                    when m.failed_at is not null then 'failed'
                    when m.sent_at is not null then 'sent'
                    else 'queued'
                  end
           from app.mail_outbox m
           where m.user_id = u.id and m.kind = 'core.invitation'
           order by m.created_at desc, m.id desc
           limit 1
         ) end as invitation
  from better_auth."user" u
  join public.user_roles r on r.user_id = u.id
  cross join lateral (
    select case
             when u.blocked_at is not null then 'blocked'
             when u.deactivated_at is not null then 'deactivated'
             when exists (
               select 1 from better_auth.account a where a."userId" = u.id and a."providerId" = 'credential'
             ) then 'active'
             else 'invited'
           end as status
  ) s
  where (select app.is_mfa_admin());

alter view app.accounts owner to app_definer;

-- migrate:down
-- Append-only: geen down-migraties (docs/framework.md §10).
