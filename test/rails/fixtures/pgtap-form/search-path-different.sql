begin;
set search_path = public, tap;
select plan(1);
set local role app_authenticated;
select ok(true, 'search-path-anders: first');
select * from finish();
rollback;
