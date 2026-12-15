begin;
set search_path = tap, public;
-- A psql meta line runs to the end of the line; the loose ' in it does not open a text, the text after it holds the role.
\echo it's
select 'a
set local role app_authenticated;
b';
select plan(1);
set local role app_authenticated;
select ok(true, 'goed-psql-metaregel-met-losse-quote: first');
select * from finish();
rollback;
