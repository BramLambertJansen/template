-- migrate:up
alter table public.x no force row level security;
alter table public.x force row level security;
