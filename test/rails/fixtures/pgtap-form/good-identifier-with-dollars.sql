begin;
set search_path = tap, public;
-- `a$$b` is an identifier with dollars and does not open a dollar quote; the block after it closes with its own `$$`.
select a$$b;
do $$
begin
  null;
set local role app_authenticated;
end
$$;
select plan(1);
set local role app_authenticated;
select ok(true, 'goed-identifier-met-dollars: first');
select * from finish();
rollback;
