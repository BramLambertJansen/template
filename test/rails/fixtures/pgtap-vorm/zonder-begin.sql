-- Without begin; but good otherwise: the search_path comes first.
set search_path = tap, public;
select plan(2);
set local role app_authenticated;
select ok(true, 'zonder-begin: first');
select ok(true, 'zonder-begin: second');
select * from finish();
