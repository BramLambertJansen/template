begin;
set search_path = tap, public;
-- One line with `--` between $$: a text literal, not a comment and not an open block.
select $$ a -- b $$;
select plan(1);
set local role app_authenticated;
select ok(true, 'goed-dollar-eenregelig-met-streepjes: first');
select * from finish();
rollback;
