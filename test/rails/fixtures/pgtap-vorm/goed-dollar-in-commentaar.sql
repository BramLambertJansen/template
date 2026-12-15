begin;
set search_path = tap, public;
-- a $$ in a comment line does not open a block
select plan(1);
set local role app_authenticated;
select ok(true, 'goed-dollar-in-commentaar: first');
select * from finish();
rollback;
