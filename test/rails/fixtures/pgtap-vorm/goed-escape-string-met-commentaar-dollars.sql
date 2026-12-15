begin;
set search_path = tap, public;
-- E'…' knows \': the string runs up to the last ', so `-- $$` is a comment and does not open a block.
select E'it\'s'; -- $$
select plan(1);
set local role app_authenticated;
select ok(true, 'goed-escape-string-met-commentaar-dollars: first');
select * from finish();
rollback;
