-- migrate:up
create table public.x (id integer primary key);
do $$
begin
  execute 'alter table public.x disable row level security';
end
$$;
