begin;
set search_path = tap, public;
select plan(1);
set local role app_authenticated;
select ok(true, 'goed-niet-gesloten-tekst-aan-het-eind: first');
select * from finish();
rollback;
-- An unclosed ' at the end of the file: no crash and no violation, the shape above is valid.
select 'not closed
set local role app_authenticated;
