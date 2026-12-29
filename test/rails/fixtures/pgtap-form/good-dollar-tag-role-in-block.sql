begin;
set search_path = tap, public;
-- A block with a tag ($x$): the role is in the block and does not count before the plan.
do $x$
begin
  null;
set local role app_authenticated;
end
$x$;
select plan(1);
set local role app_authenticated;
select ok(true, 'goed-dollar-tag-rol-in-blok: first');
select * from finish();
rollback;
