\set ON_ERROR_STOP on
\set QUIET 1
-- Good shape (R-TEST-05): psql meta lines and comments are allowed before and after begin;
begin;
-- a comment between begin and the search_path is allowed

set search_path = tap, public;
select plan(3);
set local role app_authenticated;
select ok(true, 'goed: first');
select ok(true, 'goed: second');
select ok(true, 'goed: third');
select * from finish();
rollback;
