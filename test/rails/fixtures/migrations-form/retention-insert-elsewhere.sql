-- migrate:up
alter table app.retention no force row level security;
insert into public.x values (1);
alter table app.retention force row level security;
