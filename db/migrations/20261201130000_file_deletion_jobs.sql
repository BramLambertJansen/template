-- migrate:up
-- Opruimen van bestanden (spec bestandsopslag, deel C; ADR 0050 punt 1–2): de taak files.delete-blobs claimt sleutels uit
-- app.file_deletions, verwijdert de objecten buiten de transactie en rondt per geslaagde delete af. Beide functies klasse job:
-- execute alleen voor app_jobs (db/tests/functies.sql). app_jobs heeft geen tabelrechten; de policy file_deletions_definer_all
-- (20261127120000_files.sql) geeft app_definer de rijen.

-- Claimt hooguit p_limit sleutels waarvan claimed_until leeg of verstreken is en queued_at minstens p_min_age_seconds geleden
-- ligt (files/AC-32: een upload-URL die nog gold toen de rij verdween, is dan verlopen); zet claimed_until op nu plus de lease en
-- verhoogt attempts. for update skip locked: twee runners tegelijk krijgen nooit dezelfde sleutel (files/AC-26).
-- 100 = FILE_DELETION_BATCH, 600 = FILE_DELETION_CLAIM_SECONDS (src/shared/limits.ts), 900 = MAX_FILE_URL_TTL_SECONDS (core);
-- gelijkheidstests in test/jobs/files-delete-blobs-limits.int.test.ts en test/jobs/files-delete-blobs.int.test.ts.
-- Een p_limit of p_min_age_seconds buiten die grenzen faalt met 22023.
create function app.claim_file_deletions(p_limit integer, p_min_age_seconds integer) returns setof text
  language plpgsql volatile security definer set search_path = ''
  as $$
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

alter function app.claim_file_deletions(integer, integer) owner to app_definer;
revoke all on function app.claim_file_deletions(integer, integer) from public;
grant execute on function app.claim_file_deletions(integer, integer) to app_jobs;
-- Verwijdert de rij van een sleutel na een geslaagde delete van het object; een sleutel zonder rij is geen fout.
create function app.finish_file_deletion(p_key text) returns void
  language sql volatile security definer set search_path = ''
  as $$
    delete from app.file_deletions where storage_key = p_key
  $$;

alter function app.finish_file_deletion(text) owner to app_definer;
revoke all on function app.finish_file_deletion(text) from public;
grant execute on function app.finish_file_deletion(text) to app_jobs;

-- migrate:down
-- Append-only: geen down-migraties (docs/framework.md §10).
