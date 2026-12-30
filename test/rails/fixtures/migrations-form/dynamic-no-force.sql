-- migrate:up
do $$
begin
  execute format('alter table %I no force row level security', 'x');
end
$$;
