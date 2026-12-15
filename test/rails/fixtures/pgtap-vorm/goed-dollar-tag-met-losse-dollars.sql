begin;
set search_path = tap, public;
-- Inside $x$ a loose $$ is plain text: only $x$ closes the block, then the plan follows.
do $x$
begin
  raise notice '$$';
end
$x$;
select plan(1);
set local role app_authenticated;
select ok(true, 'goed-dollar-tag-met-losse-dollars: first');
select * from finish();
rollback;
