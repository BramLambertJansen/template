begin;
set search_path = tap, public;
-- `somE'x\'` is the identifier somE with a plain text 'x\' (not an E text: `\'` is not an escape); the text after it holds the role.
select somE'x\';
select 'a
set local role app_authenticated;
b';
select plan(1);
set local role app_authenticated;
select ok(true, 'goed-identifier-eindigt-op-e: first');
select * from finish();
rollback;
