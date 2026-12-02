-- migrate:up
create table public.x (id integer primary key);
comment on table public.x is 'nooit disable row level security op deze tabel';
