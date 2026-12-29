-- migrate:up
-- The check does not read security definer in a do block or in dynamic SQL as a create: that fails.
do $$
begin
  create function app.verstopt() returns boolean
    language sql security definer set search_path = ''
    as 'select true';
end
$$;
create function app.maak() returns void
  language plpgsql set search_path = ''
  as $$
  begin
    execute 'create function app.later() returns boolean language sql security definer as ''select true''';
  end
  $$;
