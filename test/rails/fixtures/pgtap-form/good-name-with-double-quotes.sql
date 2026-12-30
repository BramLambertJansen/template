begin;
set search_path = tap, public;
-- A name with "" stays a name: `--` and `$$` in it are not a comment or a dollar quote, and the role is in the name.
select 1 as "a"" -- $$ b
set local role app_authenticated;
c";
select plan(1);
set local role app_authenticated;
select ok(true, 'goed-naam-met-dubbele-aanhalingstekens: first');
select * from finish();
rollback;
