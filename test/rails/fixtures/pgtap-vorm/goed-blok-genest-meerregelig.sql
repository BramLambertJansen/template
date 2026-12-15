begin;
set search_path = tap, public;
-- A nested block comment over several lines: the first `*/` closes only the inner block, the role is still in the outer one.
/* a /* b */
set local role app_authenticated;
*/
select plan(1);
set local role app_authenticated;
select ok(true, 'goed-blok-genest-meerregelig: first');
select * from finish();
rollback;
