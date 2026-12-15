begin;
set search_path = tap, public;
-- Inside $x$ a loose $$ is plain text: the block closes with $x$, so the role before the plan does count.
do $x$
begin
  raise notice '$$';
end
$x$;
set local role app_authenticated;
select plan(1);
select ok(true, 'rol-na-tagblok-met-losse-dollars: first');
select * from finish();
rollback;
