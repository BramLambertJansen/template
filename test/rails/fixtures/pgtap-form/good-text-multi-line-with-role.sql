begin;
set search_path = tap, public;
-- Text with '' over several lines: the line that starts with `set local role` is in the text and does not count.
select 'it''s a text
set local role app_authenticated;
and one more ''quoted'' line';
select plan(1);
set local role app_authenticated;
select ok(true, 'goed-tekst-meerregelig-met-rol: first');
select * from finish();
rollback;
