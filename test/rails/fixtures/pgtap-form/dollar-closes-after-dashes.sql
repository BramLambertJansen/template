begin;
set search_path = tap, public;
-- Postgres: inside $$ `--` is plain text, so the $$ after `-- done` closes the block. Then the role follows before the plan.
do $$
begin
  null;
end; -- done $$;
set local role app_authenticated;
select plan(1);
select ok(true, 'dollar-sluit-na-streepjes: first');
select * from finish();
rollback;
