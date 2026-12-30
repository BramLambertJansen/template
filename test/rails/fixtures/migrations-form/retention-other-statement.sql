-- migrate:up
alter table app.retention no force row level security;
update app.retention set reason = 'x';
alter table app.retention force row level security;
