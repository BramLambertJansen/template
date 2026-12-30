-- migrate:up
create table public.x (id integer primary key);
comment on table public.x is 'never disable row level security on this table';
