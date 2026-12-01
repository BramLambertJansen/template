-- migrate:up
alter table public.x disable row level security;
ALTER TABLE app.y DISABLE ROW LEVEL SECURITY;
