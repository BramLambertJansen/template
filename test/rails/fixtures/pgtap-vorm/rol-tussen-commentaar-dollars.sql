begin;
set search_path = tap, public;
-- helper in a $$ block
set local role app_authenticated;
-- end $$
select plan(1);
select ok(true, 'rol-tussen-commentaar-dollars: first');
select * from finish();
rollback;
