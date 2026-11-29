-- migrate:up
-- Bestandsopslag, deel B (spec docs/template/specs/bestandsopslag.md, ADR 0060): de metadata van een bestand per eigenaar, de
-- wachtrij van te verwijderen objecten en de trigger die hem vult. De inhoud staat nooit in de database, alleen in de opslag
-- achter de poort (src/core/api/storage). Tabelpatroon: docs/reviews/2026-10-10-tabelpatroon.md.

-- De grenzen 26214400 en 255 zijn MAX_FILE_BYTES en MAX_FILENAME_LENGTH (src/core/shared/limits.ts);
-- test/datapad/files-limits.int.test.ts houdt ze gelijk. storage_key volgt uit id: nooit invoer, nooit de bestandsnaam.
create table public.files (
  id uuid not null default gen_random_uuid() primary key,
  owner_id text not null default app.current_user_id() references better_auth."user" (id) on delete cascade,
  storage_key text generated always as ('files/' || id::text) stored unique,
  filename text not null,
  content_type text not null,
  size_bytes bigint not null,
  status text not null default 'pending',
  upload_expires_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint files_filename_length check (char_length(filename) >= 1 and char_length(filename) <= 255),
  -- Geen stuurtekens (C0, DEL en C1): de naam is alleen weergave; dezelfde regel staat in src/shared/contracts/files.ts.
  constraint files_filename_no_control check (filename !~ '[\u0001-\u001f\u007f-\u009f]'),
  constraint files_content_type_length check (char_length(content_type) >= 1 and char_length(content_type) <= 255),
  constraint files_size_bytes_range check (size_bytes > 0 and size_bytes <= 26214400),
  constraint files_status_known check (status in ('pending', 'ready')),
  constraint files_status_times check (
    (status = 'pending' and upload_expires_at is not null and completed_at is null)
    or (status = 'ready' and upload_expires_at is null and completed_at is not null)
  )
);
create index files_owner_created_idx on public.files (owner_id, created_at desc, id desc);
alter table public.files enable row level security;
alter table public.files force row level security;

-- Insert en update alleen op de velden uit de spec, nooit op id, owner_id, storage_key of created_at (review A1/A2).
grant select, delete on public.files to app_authenticated;
grant insert (filename, content_type, size_bytes, upload_expires_at) on public.files to app_authenticated;
grant update (status, upload_expires_at, completed_at) on public.files to app_authenticated;

create policy files_select_own on public.files
  for select to app_authenticated using (owner_id = (select app.current_user_id()));
create policy files_insert_own on public.files
  for insert to app_authenticated with check (owner_id = (select app.current_user_id()));
create policy files_update_own on public.files
  for update to app_authenticated
  using (owner_id = (select app.current_user_id())) with check (owner_id = (select app.current_user_id()));
create policy files_delete_own on public.files
  for delete to app_authenticated using (owner_id = (select app.current_user_id()));

-- app.purge_expired (ADR 0051 punt 14) ruimt alleen verlopen pending-rijen op; een ready-rij (upload_expires_at null) valt erbuiten.
grant select, delete on public.files to app_definer;
create policy files_definer_select on public.files
  for select to app_definer using (upload_expires_at < (select app.retention_cutoff('public.files')));
create policy files_definer_delete_expired on public.files
  for delete to app_definer using (upload_expires_at < (select app.retention_cutoff('public.files')));

-- De wachtrij van objecten die uit de opslag moeten (deel C: taak files.delete-blobs). Geen foreign key: de rij blijft staan
-- nadat het bestand uit public.files is verdwenen.
create table app.file_deletions (
  storage_key text primary key,
  queued_at timestamptz not null default now(),
  claimed_until timestamptz,
  attempts integer not null default 0
);
alter table app.file_deletions enable row level security;
alter table app.file_deletions force row level security;

grant select, insert, update, delete on app.file_deletions to app_definer;
create policy file_deletions_definer_all on app.file_deletions
  for all to app_definer using (true) with check (true);

-- Na elke delete op public.files (ook via de cascade van een accountverwijdering en door app.purge_expired) komt de sleutel in
-- de wachtrij; staat hij er al, dan niets.
create function app.enqueue_file_deletion() returns trigger
  language plpgsql volatile security definer set search_path = ''
  as $$
  begin
    insert into app.file_deletions (storage_key) values (old.storage_key)
      on conflict (storage_key) do nothing;
    return null;
  end
  $$;

alter function app.enqueue_file_deletion() owner to app_definer;
revoke all on function app.enqueue_file_deletion() from public;

create trigger files_enqueue_deletion
  after delete on public.files
  for each row execute function app.enqueue_file_deletion();

-- Bewaarcatalogus (R-DB-17): FORCE tijdelijk uit, alleen deze rijen erin, FORCE weer aan.
alter table app.retention no force row level security;
insert into app.retention values
  ('public.files', 'upload_expires_at', interval '0 seconds', 'app',
   'onvoltooide upload; een ready-rij (tijdkolom null) blijft zolang het account bestaat'),
  ('app.file_deletions', 'queued_at', null, 'app',
   'taak files.delete-blobs verwijdert de rij na een geslaagde delete');
alter table app.retention force row level security;

-- migrate:down
-- Append-only: geen down-migraties (docs/framework.md §10).
